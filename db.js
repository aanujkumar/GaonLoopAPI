import sql from 'mssql';
import 'dotenv/config';

let pool;
export async function getPool(cs = process.env.DB_CONNECTION) {
  if (!cs) throw new Error('DB_CONNECTION is missing in server/.env');
  if (cs !== process.env.DB_CONNECTION) return new sql.ConnectionPool(cs).connect();
  if (!pool) pool = await new sql.ConnectionPool(cs).connect();
  return pool;
}
// query('SELECT ... WHERE Id=@id', { id: 1 }) -> array of rows
export async function query(text, params = {}) {
  const req = (await getPool()).request();
  for (const [k, v] of Object.entries(params)) req.input(k, v === undefined ? null : v);
  return (await req.query(text)).recordset || [];
}
