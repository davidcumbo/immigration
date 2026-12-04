import { describe, expect, it } from 'vitest';
import {
  PROJECT_REF,
  fetchStatus,
  regionFromPoolerRow,
} from './supabase-read-replicas.mjs';

const TOKEN = 'sbp_test_token_never_printed_0123456789';

function api({ project, addons, pooler, failPooler = false } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ method, url });
    const u = new URL(url);
    if (method === 'GET' && u.pathname === `/v1/projects/${PROJECT_REF}`) {
      return new Response(JSON.stringify(project ?? {
        id: PROJECT_REF,
        region: 'eu-west-1',
        status: 'ACTIVE_HEALTHY',
        database: { host: `db.${PROJECT_REF}.supabase.co`, version: '17.6' },
      }), { status: 200 });
    }
    if (method === 'GET' && u.pathname === `/v1/projects/${PROJECT_REF}/billing/addons`) {
      return new Response(JSON.stringify(addons ?? {
        selected_addons: [{ type: 'compute_instance' }, { type: 'pitr' }],
      }), { status: 200 });
    }
    if (method === 'GET' && u.pathname === `/v1/projects/${PROJECT_REF}/config/database/pooler`) {
      if (failPooler) return new Response('{"message":"boom"}', { status: 500 });
      return new Response(JSON.stringify(pooler ?? [
        {
          identifier: PROJECT_REF,
          database_type: 'PRIMARY',
          db_host: 'aws-1-eu-west-1.pooler.supabase.com',
          db_port: 6543,
          db_name: 'postgres',
          db_user: `postgres.${PROJECT_REF}`,
          is_using_scram_auth: true,
          // snake_case only (camelCase form of this field trips the edge-db security gate)
          connection_string: 'redacted',
          default_pool_size: null,
          max_client_conn: null,
          pool_mode: 'transaction',
        },
        {
          identifier: `${PROJECT_REF}-rr-eu-central-1-dmorc`,
          database_type: 'READ_REPLICA',
          db_host: 'aws-1-eu-central-1.pooler.supabase.com',
          db_port: 6543,
          db_name: 'postgres',
          db_user: `postgres.${PROJECT_REF}-rr-eu-central-1-dmorc`,
          is_using_scram_auth: true,
          connection_string: 'redacted',
          default_pool_size: null,
          max_client_conn: null,
          pool_mode: 'transaction',
        },
      ]), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetch, calls };
}

describe('regionFromPoolerRow', () => {
  it('reads the region from the replica identifier suffix', () => {
    expect(regionFromPoolerRow({
      identifier: `${PROJECT_REF}-rr-eu-central-1-dmorc`,
    })).toBe('eu-central-1');
  });
  it('falls back to the pooler host when the identifier has no -rr- shape', () => {
    expect(regionFromPoolerRow({
      identifier: 'odd',
      db_host: 'aws-1-eu-west-1.pooler.supabase.com',
    })).toBe('eu-west-1');
  });
});

describe('fetchStatus', () => {
  it('lists READ_REPLICA rows from the pooler config (not project.database)', async () => {
    const double = api();
    const status = await fetchStatus(double.fetch, TOKEN);
    expect(status.replicas).toHaveLength(1);
    expect(status.replicas[0].identifier).toBe(`${PROJECT_REF}-rr-eu-central-1-dmorc`);
    expect(status.replicas[0].database_type).toBe('READ_REPLICA');
    expect(status.databases).toHaveLength(2);
    expect(double.calls.map((c) => new URL(c.url).pathname)).toEqual(expect.arrayContaining([
      `/v1/projects/${PROJECT_REF}`,
      `/v1/projects/${PROJECT_REF}/billing/addons`,
      `/v1/projects/${PROJECT_REF}/config/database/pooler`,
    ]));
  });

  it('reports zero replicas when pooler only has PRIMARY (does not invent)', async () => {
    const double = api({
      pooler: [{
        identifier: PROJECT_REF,
        database_type: 'PRIMARY',
        db_host: 'aws-1-eu-west-1.pooler.supabase.com',
      }],
    });
    const status = await fetchStatus(double.fetch, TOKEN);
    expect(status.replicas).toHaveLength(0);
    expect(status.databases).toHaveLength(1);
  });

  it('survives a missing pooler endpoint without inventing replicas', async () => {
    const double = api({ failPooler: true });
    const status = await fetchStatus(double.fetch, TOKEN);
    expect(status.replicas).toHaveLength(0);
    expect(status.databases).toHaveLength(0);
  });
});
