import React from 'react';
import { motion } from 'motion/react';
import { ArrowDownLeft, ArrowUpRight, Trash2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { supabase } from '../../lib/supabase';
import { formatJourneyMoney } from '../../lib/journeyMoney';
import '../ui/listRows.css';
import './journey.css';
import { AddRow, TopicRow, ValueRow } from './JourneyRows';

interface JourneyFinancialTabProps {
  profile: any;
  expenses: any[];
  income: any[];
  setIncome: React.Dispatch<React.SetStateAction<any[]>>;
  totalSpent: number;
  currentBalance: number;
  handleAddIncome: () => void;
  handleAddExpense: () => void;
  handleDeleteExpense: (id: string) => void;
  /** The open screen (`?screen=`): null is the tool's list; 'income' and 'expenses' are the two lists. */
  screen: string | null;
  onOpenScreen: (screen: string) => void;
  t: (key: string) => string;
}

export const JourneyFinancialTab: React.FC<JourneyFinancialTabProps> = ({
  profile,
  expenses,
  income,
  setIncome,
  totalSpent,
  currentBalance,
  handleAddIncome,
  handleAddExpense,
  handleDeleteExpense,
  screen,
  onOpenScreen,
  t
}) => {
  return (
    <motion.div
      key="financial"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
    >
      {screen === null && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('journeyFinancialSummary')}</h2>
            <div className="ui-card">
              <ValueRow label={t('initialBudget')} value={formatJourneyMoney(profile?.initial_budget || 0, profile?.budget_currency)} />
              <ValueRow label={t('totalSpent')} value={formatJourneyMoney(totalSpent, profile?.budget_currency)} />
              <ValueRow label={t('currentBalance')} value={formatJourneyMoney(currentBalance, profile?.budget_currency)} accent />
            </div>
          </section>

          <section>
            <h2 className="ui-list-heading">{t('financialTransactions')}</h2>
            <nav className="ui-card" aria-label={t('financialTransactions')}>
              <TopicRow icon={ArrowDownLeft} label={t('income')} value={String(income.length)} onOpen={() => onOpenScreen('income')} />
              <TopicRow icon={ArrowUpRight} label={t('journeyExpenses')} value={String(expenses.length)} onOpen={() => onOpenScreen('expenses')} />
            </nav>
          </section>
        </div>
      )}

      {screen === 'income' && (
        <div className="ui-card">
          {income.length === 0 && (
            <div className="ui-list-row"><span className="ui-list-main ui-list-desc">{t('noFinancialRecordFound')}</span></div>
          )}
          {income.map((inc) => (
            <div key={inc.id} className="ui-list-row">
              <span className="ui-list-main">
                <span className="ui-list-title">{inc.description}</span>
                <span className="ui-list-desc">{format(parseISO(inc.date), 'dd/MM/yyyy')}</span>
              </span>
              <span className="ui-list-value text-accent">+{formatJourneyMoney(Number(inc.amount), profile?.budget_currency)}</span>
              <button
                type="button"
                className="ui-control"
                aria-label={t('deleteTitle')}
                onClick={async () => {
                  try {
                    const { error } = await supabase.from('journey_expenses').delete().eq('id', inc.id);
                    if (error) throw error;
                    setIncome(income.filter(i => i.id !== inc.id));
                  } catch (err) {
                    console.error('Error deleting income:', err);
                  }
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <AddRow label={t('addIncome')} onAdd={handleAddIncome} />
        </div>
      )}

      {screen === 'expenses' && (
        <div className="ui-card">
          {expenses.length === 0 && (
            <div className="ui-list-row"><span className="ui-list-main ui-list-desc">{t('noFinancialRecordFound')}</span></div>
          )}
          {expenses.map((exp) => (
            <div key={exp.id} className="ui-list-row">
              <span className="ui-list-main">
                <span className="ui-list-title">{exp.description}</span>
                <span className="ui-list-desc">{exp.category} · {format(parseISO(exp.date), 'dd/MM/yyyy')}</span>
              </span>
              <span className="ui-list-value">-{formatJourneyMoney(Number(exp.amount), profile?.budget_currency)}</span>
              <button
                type="button"
                className="ui-control"
                aria-label={t('deleteTitle')}
                onClick={() => handleDeleteExpense(exp.id)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <AddRow label={t('addExpense')} onAdd={handleAddExpense} />
        </div>
      )}
    </motion.div>
  );
};
