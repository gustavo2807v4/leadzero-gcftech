-- CreateTable
CREATE TABLE "PanelAccount" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "passwordHash" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PanelAccount_pkey" PRIMARY KEY ("id")
);
