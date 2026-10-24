import { describe, expect, it } from 'vitest';
import { PLAN_TASK_COLUMNS, orderedPlanTasks } from './tasks';

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const row = (n: number, extra: Record<string, unknown> = {}) => ({ id: id(n), title: `Tarefa ${n}`, status: 'todo', priority: 'normal', due_date: null, stage: null, category: 'other', source: 'member', ...extra });

describe('orderedPlanTasks — the whole action plan, in the order the plan shows it', () => {
  it('puts what is still to do first — by priority, then the nearest date, then the order they were made — and what is done last, the latest first', () => {
    const tasks = orderedPlanTasks([
      row(1, { status: 'done', completed_at: '2026-10-01T10:00:00Z' }),
      row(2, { priority: 'low' }),
      row(3, { priority: 'urgent', due_date: '2026-11-05' }),
      row(4, { status: 'done', completed_at: '2026-10-20T10:00:00Z' }),
      row(5, { priority: 'urgent', due_date: '2026-11-01' }),
      row(6, { priority: 'normal', due_date: null }),
      row(7, { priority: 'normal', due_date: '2026-12-01' }),
      row(8, { priority: 'normal', due_date: null }),
    ]);
    expect(tasks?.map((task) => task.title)).toEqual(['Tarefa 5', 'Tarefa 3', 'Tarefa 7', 'Tarefa 6', 'Tarefa 8', 'Tarefa 2', 'Tarefa 4', 'Tarefa 1']);
  });

  it('reads an older row, made before the plan had a status, by its old checkbox', () => {
    const tasks = orderedPlanTasks([
      { id: id(1), title: 'Pedir o passaporte', is_completed: true },
      { id: id(2), title: 'Marcar consulta', is_completed: false },
    ]);
    expect(tasks).toEqual([
      { id: id(2), title: 'Marcar consulta', status: 'todo', priority: 'normal', due_date: null, stage: null, category: 'other', source: 'member' },
      { id: id(1), title: 'Pedir o passaporte', status: 'done', priority: 'normal', due_date: null, stage: null, category: 'other', source: 'member' },
    ]);
  });

  it('turns a value the plan does not know into its neutral one, and cuts a date to the day', () => {
    const [task] = orderedPlanTasks([row(1, { status: 'archived', priority: 'critical', category: 'nonsense', due_date: '2026-11-05T00:00:00+00:00', stage: 'apply_visa', source: 'panfilo' })])!;
    expect(task).toMatchObject({ status: 'todo', priority: 'normal', category: 'other', due_date: '2026-11-05', stage: 'apply_visa', source: 'panfilo' });
  });

  it('leaves out a row it cannot show, bounds a long title, and is null — not an empty plan — when the rows could not be read', () => {
    const tasks = orderedPlanTasks([row(1), { id: 'not-an-id', title: 'x' }, { id: id(3), title: '   ' }, null, 'junk', row(5, { title: 'T'.repeat(500) })])!;
    expect(tasks.map((task) => task.id)).toEqual([id(1), id(5)]);
    expect(tasks[1].title).toHaveLength(200);
    expect(orderedPlanTasks(null)).toBeNull();
    expect(orderedPlanTasks({ message: 'boom' })).toBeNull();
    expect(orderedPlanTasks([])).toEqual([]);
  });

  it('asks for the columns it reads', () => {
    for (const column of ['id', 'title', 'status', 'priority', 'due_date', 'stage', 'category', 'source', 'is_completed', 'completed_at']) {
      expect(PLAN_TASK_COLUMNS.split(',')).toContain(column);
    }
  });
});
