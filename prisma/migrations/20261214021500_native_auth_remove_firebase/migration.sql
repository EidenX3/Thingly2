-- DropIndex
DROP INDEX `User_firebaseUid_key` ON `User`;

-- AlterTable
ALTER TABLE `User`
    DROP COLUMN `firebaseUid`,
    ADD COLUMN `passwordHash` VARCHAR(255) NULL;
