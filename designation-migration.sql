-- MySQL 8. Select the existing application database before importing.
-- Pause application writes and migration jobs for the duration of the import.
-- Run without mysql --force so errors stop the import.
-- Implements the December 7 designation backfill and December 8 constraint.
-- Requires the December 7 schema adoption and organization backfill first.

DELIMITER $$
DROP PROCEDURE IF EXISTS hrms_apply_designation_20261208$$
CREATE PROCEDURE hrms_apply_designation_20261208()
BEGIN
  DECLARE ledger_name VARCHAR(64);
  DECLARE ledger_count INT;
  DECLARE old_key VARCHAR(64);
  DECLARE backfill_pending BOOLEAN;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  SELECT COUNT(*), MIN(TABLE_NAME) INTO ledger_count, ledger_name
  FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) = 'sequelizemeta';
  IF ledger_count <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Expected one migration ledger in the selected database';
  END IF;

  SET @hrms_ledger = CONCAT(CHAR(96), REPLACE(ledger_name, CHAR(96), REPEAT(CHAR(96), 2)), CHAR(96));
  SET @hrms_sql = CONCAT(
    'SELECT COUNT(*) INTO @hrms_prerequisites FROM ', @hrms_ledger,
    ' WHERE name IN (''20261207000001-adopt-hrms-schema.js'', ''20261207000002-backfill-legacy-organization.js'')'
  );
  PREPARE hrms_statement FROM @hrms_sql;
  EXECUTE hrms_statement;
  DEALLOCATE PREPARE hrms_statement;
  IF @hrms_prerequisites <> 2 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Apply December 7 schema adoption and organization backfill first';
  END IF;

  SET @hrms_backfill = '20261207000003-backfill-designation-departments.js';
  SET @hrms_required = '20261208000001-require-designation-department.js';
  SET @hrms_sql = CONCAT('SELECT COUNT(*) INTO @hrms_applied FROM ', @hrms_ledger, ' WHERE name = ?');
  PREPARE hrms_statement FROM @hrms_sql;
  EXECUTE hrms_statement USING @hrms_backfill;
  DEALLOCATE PREPARE hrms_statement;
  SET backfill_pending = @hrms_applied = 0;

  START TRANSACTION;
  IF backfill_pending THEN
    UPDATE designations AS designation
    JOIN (
      SELECT employee.designation_id, MIN(department.id) AS department_id,
        MIN(department.branch_id) AS branch_id
      FROM employees AS employee
      LEFT JOIN departments AS department ON department.id = employee.department_id
      WHERE employee.designation_id IS NOT NULL
      GROUP BY employee.designation_id
      HAVING COUNT(*) = COUNT(department.id) AND COUNT(DISTINCT department.id) = 1
    ) AS evidence ON evidence.designation_id = designation.id
    SET designation.department_id = evidence.department_id,
        designation.branch_id = COALESCE(designation.branch_id, evidence.branch_id)
    WHERE designation.department_id IS NULL
      AND (designation.branch_id IS NULL OR designation.branch_id = evidence.branch_id);
  END IF;

  IF EXISTS (
    SELECT 1 FROM designations AS designation
    LEFT JOIN departments AS department ON department.id = designation.department_id
    WHERE department.id IS NULL
  ) THEN
    SELECT designation.id AS designation_requiring_department
    FROM designations AS designation
    LEFT JOIN departments AS department ON department.id = designation.department_id
    WHERE department.id IS NULL ORDER BY designation.id LIMIT 20;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Assign valid departments to the listed designations and rerun';
  END IF;

  SET @hrms_sql = CONCAT(
    'INSERT INTO ', @hrms_ledger, ' (name) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM ', @hrms_ledger, ' WHERE name = ?)'
  );
  PREPARE hrms_statement FROM @hrms_sql;
  EXECUTE hrms_statement USING @hrms_backfill, @hrms_backfill;
  DEALLOCATE PREPARE hrms_statement;
  COMMIT;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'designations'
      AND CONSTRAINT_NAME = 'fk_designations_department'
  ) THEN
    ALTER TABLE designations ADD CONSTRAINT fk_designations_department
      FOREIGN KEY (department_id) REFERENCES departments (id)
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS AS rules
    JOIN information_schema.KEY_COLUMN_USAGE AS columns_used
      USING (CONSTRAINT_SCHEMA, CONSTRAINT_NAME, TABLE_NAME)
    WHERE rules.CONSTRAINT_SCHEMA = DATABASE() AND rules.TABLE_NAME = 'designations'
      AND rules.CONSTRAINT_NAME = 'fk_designations_department'
      AND rules.DELETE_RULE = 'RESTRICT' AND rules.UPDATE_RULE = 'CASCADE'
      AND columns_used.COLUMN_NAME = 'department_id'
      AND columns_used.REFERENCED_TABLE_SCHEMA = DATABASE()
      AND columns_used.REFERENCED_TABLE_NAME = 'departments'
      AND columns_used.REFERENCED_COLUMN_NAME = 'id'
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unexpected fk_designations_department definition';
  END IF;

  SELECT MIN(CONSTRAINT_NAME) INTO old_key
  FROM information_schema.KEY_COLUMN_USAGE
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'designations'
    AND COLUMN_NAME = 'department_id' AND REFERENCED_TABLE_NAME IS NOT NULL
    AND CONSTRAINT_NAME <> 'fk_designations_department';
  WHILE old_key IS NOT NULL DO
    SET @hrms_ddl = CONCAT('ALTER TABLE designations DROP FOREIGN KEY ',
      CHAR(96), REPLACE(old_key, CHAR(96), REPEAT(CHAR(96), 2)), CHAR(96));
    PREPARE hrms_statement FROM @hrms_ddl;
    EXECUTE hrms_statement;
    DEALLOCATE PREPARE hrms_statement;
    SELECT MIN(CONSTRAINT_NAME) INTO old_key
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'designations'
      AND COLUMN_NAME = 'department_id' AND REFERENCED_TABLE_NAME IS NOT NULL
      AND CONSTRAINT_NAME <> 'fk_designations_department';
  END WHILE;

  IF EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'designations'
      AND COLUMN_NAME = 'department_id' AND IS_NULLABLE = 'YES'
  ) THEN
    ALTER TABLE designations MODIFY COLUMN department_id INT NOT NULL;
  END IF;

  PREPARE hrms_statement FROM @hrms_sql;
  EXECUTE hrms_statement USING @hrms_required, @hrms_required;
  DEALLOCATE PREPARE hrms_statement;
END$$

CALL hrms_apply_designation_20261208()$$
DROP PROCEDURE hrms_apply_designation_20261208$$
DELIMITER ;
