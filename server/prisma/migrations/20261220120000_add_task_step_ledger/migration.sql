-- AlterTable
ALTER TABLE "task_steps" ADD COLUMN     "step_key" TEXT,
ADD COLUMN     "step_verified" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "task_steps_step_key_idx" ON "task_steps"("step_key");
