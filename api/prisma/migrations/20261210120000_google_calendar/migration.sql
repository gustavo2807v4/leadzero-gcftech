-- AlterTable
ALTER TABLE "Meeting" ADD COLUMN     "calendarEventId" TEXT,
ADD COLUMN     "calendarSyncedAt" TIMESTAMPTZ(3),
ADD COLUMN     "meetLink" TEXT;
