-- AlterTable
ALTER TABLE "Message" ADD COLUMN "reasoning" TEXT;
ALTER TABLE "Message" ADD COLUMN "reasoningDurationMs" INTEGER;

-- AlterTable
ALTER TABLE "Model" ADD COLUMN "capabilities" TEXT;
