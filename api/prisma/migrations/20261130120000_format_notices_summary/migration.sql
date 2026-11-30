-- CreateEnum
CREATE TYPE "MeetingFormat" AS ENUM ('WHATSAPP', 'MEET');

-- CreateTable
CREATE TABLE "Notice" (
    "id" SERIAL NOT NULL,
    "conversationId" INTEGER,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Notice_sentAt_idx" ON "Notice"("sentAt");

-- CreateIndex
CREATE INDEX "Notice_conversationId_kind_createdAt_idx" ON "Notice"("conversationId", "kind", "createdAt");

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Avisos ainda nao entregues passam para a tabela nova antes de a coluna sumir
INSERT INTO "Notice" ("conversationId", "kind", "text")
SELECT "conversationId", 'reuniao', "pendingNotice" FROM "Meeting" WHERE "pendingNotice" IS NOT NULL ORDER BY "id";

-- AlterTable
ALTER TABLE "Meeting" DROP COLUMN "pendingNotice",
ADD COLUMN     "format" "MeetingFormat" NOT NULL DEFAULT 'WHATSAPP',
ADD COLUMN     "summary" TEXT;
