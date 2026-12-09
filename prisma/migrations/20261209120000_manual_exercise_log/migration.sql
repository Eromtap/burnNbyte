ALTER TABLE "ExerciseLog" ADD COLUMN "performedDate" TIMESTAMP(3), ADD COLUMN "durationMinutes" DOUBLE PRECISION;
CREATE INDEX "ExerciseLog_userId_performedDate_idx" ON "ExerciseLog"("userId", "performedDate");
