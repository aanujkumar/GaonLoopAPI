// Creates the database, tables and seed data if they do not exist. Runs on every server start.
import bcrypt from 'bcryptjs';
import 'dotenv/config';
import { fileURLToPath } from 'url';
import fs from 'fs';
import path from 'path';
import { getPool, query } from './db.js';
import { ENTITIES, ACCOUNTS } from './seed.js';

const SCHEMA = `
IF OBJECT_ID('dbo.Users','U') IS NULL CREATE TABLE dbo.Users(
  Id INT IDENTITY PRIMARY KEY, Name NVARCHAR(100) NOT NULL, Email NVARCHAR(150) NOT NULL UNIQUE,
  PasswordHash NVARCHAR(200) NOT NULL, Role NVARCHAR(20) NOT NULL DEFAULT 'villager', Village NVARCHAR(100) NULL,
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF OBJECT_ID('dbo.Listings','U') IS NULL CREATE TABLE dbo.Listings(
  Id INT IDENTITY PRIMARY KEY, Type NVARCHAR(30) NOT NULL, Name NVARCHAR(200) NOT NULL, NameHi NVARCHAR(200) NULL,
  Village NVARCHAR(100) NULL, Detail NVARCHAR(300) NULL, Tag NVARCHAR(40) NULL, Img NVARCHAR(300) NULL,
  Status NVARCHAR(20) NOT NULL DEFAULT 'pending', CreatedBy INT NULL REFERENCES dbo.Users(Id),
  Phone NVARCHAR(30) NULL, Address NVARCHAR(400) NULL, Lat FLOAT NULL, Lng FLOAT NULL,
  Rating FLOAT NULL, Reviews INT NULL, PlaceId NVARCHAR(200) NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF OBJECT_ID('dbo.SavedItems','U') IS NULL CREATE TABLE dbo.SavedItems(
  UserId INT NOT NULL REFERENCES dbo.Users(Id) ON DELETE CASCADE, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE,
  PRIMARY KEY(UserId, ListingId));
IF COL_LENGTH('dbo.Users','Phone') IS NULL ALTER TABLE dbo.Users ADD Phone NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.Users','WaOptIn') IS NULL ALTER TABLE dbo.Users ADD WaOptIn BIT NOT NULL CONSTRAINT DF_Users_WaOptIn DEFAULT 0;
IF OBJECT_ID('dbo.Notifications','U') IS NULL CREATE TABLE dbo.Notifications(
  Id INT IDENTITY PRIMARY KEY, UserId INT NOT NULL REFERENCES dbo.Users(Id) ON DELETE CASCADE, Title NVARCHAR(200) NOT NULL,
  Body NVARCHAR(500) NULL, Link NVARCHAR(200) NULL, IsRead BIT NOT NULL DEFAULT 0, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF OBJECT_ID('dbo.Responses','U') IS NULL CREATE TABLE dbo.Responses(
  Id INT IDENTITY PRIMARY KEY, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE, UserId INT NOT NULL REFERENCES dbo.Users(Id),
  Name NVARCHAR(100) NOT NULL, Mobile NVARCHAR(20) NOT NULL, Message NVARCHAR(300) NULL, Status NVARCHAR(20) NOT NULL DEFAULT 'pending',
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), CONSTRAINT UQ_Resp UNIQUE(ListingId, UserId));
IF OBJECT_ID('dbo.Applications','U') IS NULL CREATE TABLE dbo.Applications(
  Id INT IDENTITY PRIMARY KEY, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE, UserId INT NULL,
  Name NVARCHAR(100) NOT NULL, Mobile NVARCHAR(20) NOT NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());`;

async function ensureDatabase() {
  const cs = process.env.DB_CONNECTION;
  const db = /(?:Database|Initial Catalog)=([^;]+)/i.exec(cs)?.[1];
  if (!db) throw new Error('DB_CONNECTION must contain Database=<name>');
  const master = await getPool(cs.replace(/(Database|Initial Catalog)=[^;]+/i, 'Database=master'));
  await master.request().query(`IF DB_ID(N'${db.replace(/'/g, "''")}') IS NULL CREATE DATABASE [${db.replace(/]/g, ']]')}]`);
  await master.close();
}

// Runs server/migrations/*.sql (additive, idempotent). Batches are separated by GO lines. *.rollback.sql files are never run.
async function runMigrations() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  if (!fs.existsSync(dir)) return;
  const pool = await getPool();
  for (const file of fs.readdirSync(dir).filter((f) => /\.sql$/.test(f) && !/\.rollback\.sql$/.test(f)).sort()) {
    const name = file.replace(/\.sql$/, '');
    let done = false;
    try { done = (await query('SELECT 1 x FROM dbo.SchemaMigrations WHERE Name=@n', { n: name })).length > 0; } catch { /* table not created yet */ }
    if (done) continue;
    const batches = fs.readFileSync(path.join(dir, file), 'utf8').split(/^\s*GO\s*$/gim).map((b) => b.trim()).filter(Boolean);
    for (const b of batches) await pool.request().batch(b);
    console.log(`Applied migration ${name}`);
  }
}

export async function initDb() {
  await ensureDatabase();
  await (await getPool()).request().batch(SCHEMA);
  await runMigrations();
  if (!(await query('SELECT TOP 1 Id FROM Users')).length) {
    for (const a of ACCOUNTS) {
      await query('INSERT INTO Users(Name,Email,PasswordHash,Role,Village,Phone) VALUES(@n,@e,@p,@r,@v,@ph)',
        { n: a.name, e: a.email, p: bcrypt.hashSync(a.password, 10), r: a.role, v: a.village, ph: a.phone });
    }
    console.log('Seeded demo accounts');
  }
  if (!(await query('SELECT TOP 1 Id FROM Listings')).length) {
    for (const [type, cfg] of Object.entries(ENTITIES)) for (const r of cfg.rows) {
      await query('INSERT INTO Listings(Type,Name,NameHi,Village,Detail,Tag,Img,Status,Phone) VALUES(@t,@n,@h,@v,@d,@g,@i,@s,@p)',
        { t: type, n: r.name, h: r.nameHi, v: r.village, d: r.detail, g: r.tag, i: r.img, s: r.status, p: r.phone });
    }
    console.log('Seeded listings');
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) initDb().then(() => { console.log('Database ready'); process.exit(0); }).catch((e) => { console.error(e.message); process.exit(1); });
