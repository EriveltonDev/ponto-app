CREATE TABLE IF NOT EXISTS "Employee" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "cpf" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "minutesPerDay" INTEGER NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "Employee_cpf_key" ON "Employee"("cpf");

CREATE TABLE IF NOT EXISTS "Punch" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "employeeId" INTEGER NOT NULL,
  "date" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "punchedAt" DATETIME NOT NULL,
  CONSTRAINT "Punch_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "Punch_employeeId_date_sequence_key" ON "Punch"("employeeId", "date", "sequence");
CREATE INDEX IF NOT EXISTS "Punch_employeeId_date_idx" ON "Punch"("employeeId", "date");

CREATE TABLE IF NOT EXISTS "Holiday" (
  "date" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "Workday" (
  "weekday" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "isWorkday" BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS "Adjustment" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "employeeId" INTEGER NOT NULL,
  "date" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "requestedAt" DATETIME NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" DATETIME,
  CONSTRAINT "Adjustment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "Adjustment_employeeId_date_idx" ON "Adjustment"("employeeId", "date");

CREATE TABLE IF NOT EXISTS "Setting" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "value" TEXT NOT NULL
);
