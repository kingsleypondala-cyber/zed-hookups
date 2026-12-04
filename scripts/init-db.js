require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production'
    ? { rejectUnauthorized: false }
    : false
});

async function main() {
  const schema = fs.readFileSync(
    path.join(__dirname, '..', 'schema.sql'),
    'utf8'
  );

  await pool.query(schema);
  console.log('Database tables created successfully.');
}

main()
  .catch(error => {
    console.error('Database setup failed:', error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
