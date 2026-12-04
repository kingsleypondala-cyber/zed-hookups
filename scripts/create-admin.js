require('dotenv').config();

const { Pool } = require('pg');
const bcrypt = require('bcrypt');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const displayName = process.env.ADMIN_DISPLAY_NAME || 'ZED HOOKUPS Owner';
  const birthDate = process.env.ADMIN_BIRTH_DATE;
  const country = process.env.ADMIN_COUNTRY || 'Zambia';

  if (!email || !password || !birthDate) {
    throw new Error('Set ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_BIRTH_DATE first.');
  }

  if (password.length < 12) {
    throw new Error('Admin password must be at least 12 characters.');
  }

  const existing = await pool.query(
    "SELECT id FROM users WHERE role = 'admin' LIMIT 1"
  );

  if (existing.rowCount > 0) {
    throw new Error('An administrator already exists. No second admin created.');
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await pool.query(
    `INSERT INTO users
    (email, password_hash, display_name, birth_date, country, role)
    VALUES ($1, $2, $3, $4, $5, 'admin')`,
    [email.toLowerCase().trim(), passwordHash, displayName, birthDate, country]
  );

  console.log('ZED HOOKUPS owner administrator created.');
}

main()
  .catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
