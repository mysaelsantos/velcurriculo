import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import pg from 'pg';

export type SecurityTestDatabase={
 exec(sql:string):Promise<unknown>;
 query<T=Record<string,unknown>>(sql:string,values?:unknown[]):Promise<{rows:T[]}>;
 concurrentQuery<T=Record<string,unknown>>(sql:string,values?:unknown[]):Promise<{rows:T[]}>;
 close():Promise<void>;
};

/** External mode is restricted to a new, empty, loopback-only test database. */
export async function createSecurityTestDatabase():Promise<SecurityTestDatabase>{
 const connectionString=process.env.SECURITY_TEST_DATABASE_URL;
 if(!connectionString){
  const db=new PGlite();
  return {exec:sql=>db.exec(sql),query:(sql,values)=>db.query(sql,values),concurrentQuery:(sql,values)=>db.query(sql,values),close:()=>db.close()};
 }
 const url=new URL(connectionString);
 assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'External security tests require a loopback host');
 assert(/^\/vel_security_test_[a-z0-9_]+$/.test(url.pathname),'External security tests require an isolated test database');
 const options={connectionString,ssl:false as const,connectionTimeoutMillis:10_000,statement_timeout:15_000};
 const client=new pg.Client(options);await client.connect();
 try{
  const tables=await client.query("select 1 from pg_tables where schemaname not in ('pg_catalog','information_schema') limit 1");
  assert.equal(tables.rowCount,0,'Test fixture may only initialize an empty database');
 }catch(error){await client.end();throw error;}
 const pool=new pg.Pool({...options,max:12,allowExitOnIdle:true});
 const processes=new Set<number>();
 return {
  exec:sql=>client.query(sql),
  query:async<T>(sql:string,values?:unknown[])=>({rows:(await client.query(sql,values)).rows as T[]}),
  concurrentQuery:async<T>(sql:string,values?:unknown[])=>{
   const connection=await pool.connect();
   try{
    processes.add((await connection.query('select pg_backend_pid() as id')).rows[0].id);
    return {rows:(await connection.query(sql,values)).rows as T[]};
   }finally{connection.release();}
  },
  close:async()=>{
   await pool.end();await client.end();
   if(processes.size)assert(processes.size>1,'Concurrency validation must use multiple PostgreSQL processes');
   console.log('PostgreSQL independent concurrency connections:',processes.size);
  },
 };
}
