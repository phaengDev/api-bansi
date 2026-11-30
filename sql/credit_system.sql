-- =====================================================================================
-- ລະບົບສິນເຊື່ອ (Credit / Lending) — ຕໍ່ຍອດຈາກລະບົບເງິນກູ້ທີ່ມີແລ້ວ
--   (tbl_loan, tbl_loan_installment, tbl_loan_payment, tbl_loan_accrual)
--
-- ຖານຂໍ້ມູນ: MySQL 8.x (utf8mb4)
-- ລັນຫຼັງຈາກ server ເປີດຢ່າງໜ້ອຍ 1 ເທື່ອ (ໃຫ້ autoSync ສ້າງ tbl_loan, tbl_chart_account ກ່ອນ)
--
-- ຄວາມປອດໄພ:
--   - ລັນຊ້ຳໄດ້: ຕາຕະລາງໃໝ່ໃຊ້ CREATE TABLE IF NOT EXISTS, ຖັນໃໝ່ກວດກ່ອນວ່າມີແລ້ວບໍ່
--   - ບໍ່ມີ DROP, ບໍ່ລຶບ ແລະ ບໍ່ແກ້ຂໍ້ມູນເດີມ
--   - ເພີ່ມຂໍ້ມູນພຽງ 2 ຢ່າງ: ບັນຊີໃໝ່ 5 ບັນຊີ (ສະເພາະລະຫັດທີ່ຍັງບໍ່ມີ) ແລະ ເກນຈັດຊັ້ນໜີ້ (ສະເພາະຕອນຕາຕະລາງຍັງຫວ່າງ)
--   - ບໍ່ສ້າງ foreign key (ຄືກັບ autoSync ຂອງໂປຣເຈັກ) — ໃຊ້ index ແທນ
--   ** ສຳຮອງຂໍ້ມູນ ແລະ ລອງໃນຖານຂໍ້ມູນທົດສອບກ່ອນ ລັນໃສ່ຖານຂໍ້ມູນຈິງ **
--
-- ລະຫັດສະຖານະທີ່ໃຊ້ຮ່ວມ: status 1 = ໃຊ້ງານ, 0 = ປິດໃຊ້ (ເວັ້ນແຕ່ບອກໄວ້ເປັນຢ່າງອື່ນ)
-- =====================================================================================

SET NAMES utf8mb4;

-- -------------------------------------------------------------------------------------
-- 1. ຂໍ້ມູນລູກຄ້າສິນເຊື່ອ (KYC) — ຜູ້ກູ້ ບຸກຄົນ ຫຼື ນິຕິບຸກຄົນ
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_customer` (
  `_uuid`            INT NOT NULL AUTO_INCREMENT,
  `customer_code`    VARCHAR(30)  NOT NULL,
  `customer_type`    TINYINT      NOT NULL DEFAULT 1   COMMENT '1 ບຸກຄົນ, 2 ນິຕິບຸກຄົນ',
  `partner_id`       INT          NULL                 COMMENT 'ຖ້າເປັນຄູ່ຄ້າໃນ tbl_partner ນຳ',
  `full_name`        VARCHAR(200) NOT NULL,
  `name_en`          VARCHAR(200) NULL,
  `gender`           TINYINT      NULL                 COMMENT '1 ຊາຍ, 2 ຍິງ',
  `birth_date`       DATE         NULL,
  `nationality`      VARCHAR(50)  NULL,
  `id_type`          TINYINT      NOT NULL DEFAULT 1   COMMENT '1 ບັດປະຈຳຕົວ, 2 ສຳມະໂນຄົວ, 3 ໜັງສືຜ່ານແດນ, 4 ທະບຽນວິສາຫະກິດ',
  `id_no`            VARCHAR(50)  NULL,
  `id_issue_date`    DATE         NULL,
  `id_expiry_date`   DATE         NULL,
  `tax_number`       VARCHAR(50)  NULL,
  `phone`            VARCHAR(50)  NULL,
  `phone2`           VARCHAR(50)  NULL,
  `email`            VARCHAR(150) NULL,
  `village`          VARCHAR(150) NULL,
  `district_id`      INT          NULL                 COMMENT 'tbl_district',
  `province_id`      INT          NULL                 COMMENT 'tbl_province',
  `address`          VARCHAR(255) NULL,
  `marital_status`   TINYINT      NULL                 COMMENT '1 ໂສດ, 2 ແຕ່ງງານ, 3 ຢ່າຮ້າງ, 4 ໝ້າຍ',
  `spouse_name`      VARCHAR(200) NULL,
  `spouse_id_no`     VARCHAR(50)  NULL,
  `occupation`       VARCHAR(150) NULL,
  `workplace`        VARCHAR(200) NULL,
  `monthly_income`   DECIMAL(18,2) NOT NULL DEFAULT 0,
  `monthly_expense`  DECIMAL(18,2) NOT NULL DEFAULT 0,
  `credit_limit`     DECIMAL(18,2) NOT NULL DEFAULT 0  COMMENT 'ວົງເງິນສູງສຸດທີ່ໃຫ້ກູ້ໄດ້ (0 = ບໍ່ຈຳກັດ)',
  `risk_level`       TINYINT      NOT NULL DEFAULT 1   COMMENT '1 ຕ່ຳ, 2 ກາງ, 3 ສູງ',
  `officer_id`       INT          NULL                 COMMENT 'ພະນັກງານສິນເຊື່ອທີ່ຮັບຜິດຊອບ (tbl_employee)',
  `blacklisted`      TINYINT      NOT NULL DEFAULT 0,
  `blacklist_reason` VARCHAR(255) NULL,
  `photo`            VARCHAR(255) NULL,
  `note`             VARCHAR(255) NULL,
  `status`           TINYINT      NOT NULL DEFAULT 1,
  `created_by`       INT          NULL,
  `createdAt`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  UNIQUE KEY `uq_loan_customer_code` (`customer_code`),
  KEY `idx_loan_customer_id_no` (`id_no`),
  KEY `idx_loan_customer_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 2. ຜະລິດຕະພັນສິນເຊື່ອ — ເງື່ອນໄຂຕັ້ງຕົ້ນ ທີ່ດຶງມາໃສ່ຄຳຮ້ອງ/ສັນຍາ
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_product` (
  `_uuid`               INT NOT NULL AUTO_INCREMENT,
  `product_code`        VARCHAR(30)  NOT NULL,
  `name_la`             VARCHAR(150) NOT NULL,
  `name_en`             VARCHAR(150) NULL,
  `product_kind`        TINYINT      NOT NULL DEFAULT 1  COMMENT '1 ເງິນກູ້ເງິນສົດ, 2 ຂາຍຜ່ອນ/ເຊົ່າຊື້ ສິນຄ້າ, 3 ຈຳນຳ/ຄ້ຳດ້ວຍຄຳ',
  `borrower_type`       TINYINT      NOT NULL DEFAULT 3  COMMENT '1 ບຸກຄົນ, 2 ນິຕິບຸກຄົນ, 3 ທັງສອງ',
  `currency_id`         INT          NULL                COMMENT 'null = ກີບ',
  `min_amount`          DECIMAL(18,2) NOT NULL DEFAULT 0,
  `max_amount`          DECIMAL(18,2) NOT NULL DEFAULT 0,
  `min_term`            INT          NOT NULL DEFAULT 1  COMMENT 'ຈຳນວນງວດ',
  `max_term`            INT          NOT NULL DEFAULT 12,
  `annual_rate`         DECIMAL(9,4) NOT NULL DEFAULT 0  COMMENT 'ອັດຕາດອກເບ້ຍຕໍ່ປີ (%)',
  `method`              TINYINT      NOT NULL DEFAULT 1  COMMENT 'ຄື tbl_loan.method: 1 ຜ່ອນເທົ່າກັນ, 2 ຕົ້ນເທົ່າກັນ, 3 flat, 4 ຕົ້ນງວດສຸດທ້າຍ',
  `day_basis`           TINYINT      NOT NULL DEFAULT 1  COMMENT '1 ເດືອນລະ 1/12, 2 ວັນແທ້/365',
  `frequency_months`    TINYINT      NOT NULL DEFAULT 1  COMMENT '1, 3, 6, 12',
  `upfront_fee_rate`    DECIMAL(9,4) NOT NULL DEFAULT 0  COMMENT 'ຄ່າທຳນຽມເປີດສິນເຊື່ອ (% ຂອງຍອດກູ້)',
  `upfront_fee_fixed`   DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT 'ຄ່າທຳນຽມເປີດສິນເຊື່ອ (ຈຳນວນຄົງທີ່)',
  `penalty_rate`        DECIMAL(9,4) NOT NULL DEFAULT 0  COMMENT 'ຄ່າປັບຊ້າ % ຕໍ່ວັນ',
  `penalty_base`        TINYINT      NOT NULL DEFAULT 1  COMMENT '1 ຍອດງວດທີ່ຄ້າງ (ຕົ້ນ+ດອກ), 2 ສະເພາະຕົ້ນທຶນທີ່ຄ້າງ',
  `grace_days`          INT          NOT NULL DEFAULT 0  COMMENT 'ຈຳນວນວັນຜ່ອນຜັນກ່ອນເລີ່ມຄິດຄ່າປັບ',
  `prepayment_fee_rate` DECIMAL(9,4) NOT NULL DEFAULT 0  COMMENT 'ຄ່າທຳນຽມປິດບັນຊີກ່ອນກຳນົດ (% ຂອງຕົ້ນທຶນທີ່ເຫຼືອ)',
  `require_guarantor`   TINYINT      NOT NULL DEFAULT 0,
  `require_collateral`  TINYINT      NOT NULL DEFAULT 0,
  `max_ltv`             DECIMAL(5,2) NOT NULL DEFAULT 0  COMMENT 'ຍອດກູ້ສູງສຸດ % ຂອງມູນຄ່າຫຼັກຊັບ (0 = ບໍ່ກວດ)',
  `approval_levels`     TINYINT      NOT NULL DEFAULT 1  COMMENT 'ຈຳນວນຂັ້ນອະນຸມັດ',
  `loan_account_id`     INT          NULL                COMMENT 'ບັນຊີເງິນໃຫ້ກູ້ (ຕັ້ງຕົ້ນ 1180)',
  `interest_account_id` INT          NULL                COMMENT 'ບັນຊີດອກເບ້ຍຮັບ (ຕັ້ງຕົ້ນ 4210)',
  `fee_account_id`      INT          NULL                COMMENT 'ບັນຊີລາຍຮັບຄ່າທຳນຽມ (ຕັ້ງຕົ້ນ 4230)',
  `penalty_account_id`  INT          NULL                COMMENT 'ບັນຊີລາຍຮັບຄ່າປັບ (ຕັ້ງຕົ້ນ 4240)',
  `note`                VARCHAR(255) NULL,
  `status`              TINYINT      NOT NULL DEFAULT 1,
  `created_by`          INT          NULL,
  `createdAt`           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  UNIQUE KEY `uq_loan_product_code` (`product_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 3. ຄຳຮ້ອງຂໍກູ້ — ກ່ອນເປັນສັນຍາ (tbl_loan). ອະນຸມັດ ແລະ ປ່ອຍກູ້ແລ້ວ → loan_id
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_application` (
  `_uuid`             INT NOT NULL AUTO_INCREMENT,
  `application_no`    VARCHAR(40)  NOT NULL,
  `apply_date`        DATE         NOT NULL,
  `customer_id`       INT          NOT NULL,
  `product_id`        INT          NOT NULL,
  `officer_id`        INT          NULL                COMMENT 'tbl_employee',
  `currency_id`       INT          NULL,
  `requested_amount`  DECIMAL(18,2) NOT NULL DEFAULT 0,
  `requested_term`    INT          NOT NULL DEFAULT 12,
  `annual_rate`       DECIMAL(9,4) NOT NULL DEFAULT 0  COMMENT 'ອັດຕາທີ່ສະເໜີ',
  `method`            TINYINT      NOT NULL DEFAULT 1,
  `frequency_months`  TINYINT      NOT NULL DEFAULT 1,
  `purpose`           VARCHAR(255) NULL                COMMENT 'ຈຸດປະສົງການກູ້',
  `repayment_source`  VARCHAR(255) NULL                COMMENT 'ແຫຼ່ງເງິນທີ່ຈະໃຊ້ຈ່າຍຄືນ',
  `item_description`  VARCHAR(255) NULL                COMMENT 'ຂາຍຜ່ອນ: ສິນຄ້າທີ່ຊື້',
  `item_price`        DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT 'ຂາຍຜ່ອນ: ລາຄາສິນຄ້າ',
  `down_payment`      DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT 'ຂາຍຜ່ອນ: ເງິນດາວ',
  `debt_ratio`        DECIMAL(9,4) NULL                COMMENT 'ຍອດຜ່ອນຕໍ່ເດືອນ ÷ ລາຍຮັບຕໍ່ເດືອນ (%) ຕອນປະເມີນ',
  `approved_amount`   DECIMAL(18,2) NULL,
  `approved_term`     INT          NULL,
  `approved_rate`     DECIMAL(9,4) NULL,
  `approval_level`    TINYINT      NOT NULL DEFAULT 0  COMMENT 'ຜ່ານຂັ້ນອະນຸມັດມາແລ້ວຈັກຂັ້ນ',
  `status`            TINYINT      NOT NULL DEFAULT 1  COMMENT '1 ຮ່າງ, 2 ລໍຖ້າພິຈາລະນາ, 3 ອະນຸມັດ, 4 ປະຕິເສດ, 5 ປ່ອຍກູ້ແລ້ວ, 6 ຍົກເລີກ',
  `reject_reason`     VARCHAR(255) NULL,
  `loan_id`           INT          NULL                COMMENT 'ສັນຍາທີ່ສ້າງຈາກຄຳຮ້ອງນີ້ (tbl_loan)',
  `note`              VARCHAR(255) NULL,
  `created_by`        INT          NULL,
  `createdAt`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  UNIQUE KEY `uq_loan_application_no` (`application_no`),
  KEY `idx_loan_application_customer` (`customer_id`),
  KEY `idx_loan_application_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 4. ປະຫວັດການອະນຸມັດ — ແຖວລະຂັ້ນ ລະຄົນ
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_approval` (
  `_uuid`           INT NOT NULL AUTO_INCREMENT,
  `application_id`  INT          NOT NULL,
  `level`           TINYINT      NOT NULL DEFAULT 1,
  `approver_id`     INT          NOT NULL              COMMENT 'tbl_users',
  `decision`        TINYINT      NOT NULL              COMMENT '1 ອະນຸມັດ, 2 ປະຕິເສດ, 3 ສົ່ງກັບໃຫ້ແກ້ໄຂ',
  `approved_amount` DECIMAL(18,2) NULL,
  `approved_term`   INT          NULL,
  `approved_rate`   DECIMAL(9,4) NULL,
  `comment`         VARCHAR(500) NULL,
  `decided_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_approval_application` (`application_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 5. ຜູ້ຄ້ຳປະກັນ — ຜູກກັບຄຳຮ້ອງ ແລະ/ຫຼື ສັນຍາ
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_guarantor` (
  `_uuid`            INT NOT NULL AUTO_INCREMENT,
  `application_id`   INT          NULL,
  `loan_id`          INT          NULL,
  `customer_id`      INT          NULL                 COMMENT 'ຖ້າຜູ້ຄ້ຳເປັນລູກຄ້າໃນລະບົບນຳ',
  `full_name`        VARCHAR(200) NOT NULL,
  `relationship`     VARCHAR(100) NULL                 COMMENT 'ກ່ຽວພັນກັບຜູ້ກູ້',
  `id_type`          TINYINT      NOT NULL DEFAULT 1,
  `id_no`            VARCHAR(50)  NULL,
  `phone`            VARCHAR(50)  NULL,
  `address`          VARCHAR(255) NULL,
  `occupation`       VARCHAR(150) NULL,
  `monthly_income`   DECIMAL(18,2) NOT NULL DEFAULT 0,
  `guarantee_amount` DECIMAL(18,2) NOT NULL DEFAULT 0  COMMENT 'ຍອດທີ່ຄ້ຳປະກັນ (0 = ທັງໝົດ)',
  `note`             VARCHAR(255) NULL,
  `status`           TINYINT      NOT NULL DEFAULT 1,
  `createdAt`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_guarantor_application` (`application_id`),
  KEY `idx_loan_guarantor_loan` (`loan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 6. ຫຼັກຊັບຄ້ຳປະກັນ — ຕິດຕາມມູນຄ່າ, ບ່ອນເກັບເອກະສານ ແລະ ການສົ່ງຄືນ
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_collateral` (
  `_uuid`            INT NOT NULL AUTO_INCREMENT,
  `collateral_code`  VARCHAR(30)  NULL,
  `application_id`   INT          NULL,
  `loan_id`          INT          NULL,
  `customer_id`      INT          NULL                 COMMENT 'ເຈົ້າຂອງ (ຖ້າເປັນລູກຄ້າໃນລະບົບ)',
  `collateral_type`  TINYINT      NOT NULL DEFAULT 1   COMMENT '1 ດິນ, 2 ເຮືອນ/ສິ່ງປຸກສ້າງ, 3 ລົດ, 4 ຄຳ/ເຄື່ອງປະດັບ, 5 ເງິນຝາກ, 6 ເຄື່ອງຈັກ, 9 ອື່ນໆ',
  `description`      VARCHAR(255) NOT NULL,
  `document_no`      VARCHAR(100) NULL                 COMMENT 'ເລກໃບຕາດິນ / ທະບຽນລົດ / ເລກບັນຊີເງິນຝາກ',
  `owner_name`       VARCHAR(200) NULL,
  `location`         VARCHAR(255) NULL,
  `market_value`     DECIMAL(18,2) NOT NULL DEFAULT 0,
  `appraised_value`  DECIMAL(18,2) NOT NULL DEFAULT 0  COMMENT 'ມູນຄ່າປະເມີນ (ໃຊ້ຄິດ LTV)',
  `appraisal_date`   DATE         NULL,
  `appraiser`        VARCHAR(150) NULL,
  `insurance_expiry` DATE         NULL,
  `storage`          VARCHAR(150) NULL                 COMMENT 'ບ່ອນເກັບເອກະສານ/ຂອງ',
  `received_date`    DATE         NULL,
  `returned_date`    DATE         NULL,
  `status`           TINYINT      NOT NULL DEFAULT 1   COMMENT '1 ຖືຢູ່, 2 ສົ່ງຄືນແລ້ວ, 3 ຍຶດ/ຂາຍທອດຕະຫຼາດ',
  `note`             VARCHAR(255) NULL,
  `createdAt`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_collateral_application` (`application_id`),
  KEY `idx_loan_collateral_loan` (`loan_id`),
  KEY `idx_loan_collateral_doc` (`document_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 7. ເອກະສານແນບ — ບັດ, ສຳມະໂນຄົວ, ສັນຍາທີ່ເຊັນແລ້ວ, ໃບຕາດິນ, ຮູບ
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_document` (
  `_uuid`        INT NOT NULL AUTO_INCREMENT,
  `owner_type`   VARCHAR(20)  NOT NULL                 COMMENT 'customer, application, loan, collateral, guarantor',
  `owner_id`     INT          NOT NULL,
  `doc_type`     VARCHAR(50)  NULL                     COMMENT 'ເຊັ່ນ ID_CARD, FAMILY_BOOK, CONTRACT, LAND_TITLE, PHOTO',
  `title`        VARCHAR(200) NULL,
  `file_path`    VARCHAR(255) NOT NULL,
  `file_name`    VARCHAR(200) NULL,
  `mime`         VARCHAR(100) NULL,
  `size`         INT          NULL,
  `expiry_date`  DATE         NULL,
  `uploaded_by`  INT          NULL,
  `createdAt`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_document_owner` (`owner_type`, `owner_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 8. ຄ່າປັບຊ້າ — ຄິດຕໍ່ງວດທີ່ເລີຍກຳນົດ, ຍົກເວັ້ນໄດ້ (ບັນທຶກຜູ້ອະນຸມັດ)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_penalty` (
  `_uuid`          INT NOT NULL AUTO_INCREMENT,
  `loan_id`        INT          NOT NULL,
  `installment_no` INT          NOT NULL,
  `calc_date`      DATE         NOT NULL,
  `days_late`      INT          NOT NULL DEFAULT 0,
  `base_amount`    DECIMAL(18,2) NOT NULL DEFAULT 0,
  `rate`           DECIMAL(9,4) NOT NULL DEFAULT 0     COMMENT '% ຕໍ່ວັນ',
  `amount`         DECIMAL(18,2) NOT NULL DEFAULT 0,
  `waived_amount`  DECIMAL(18,2) NOT NULL DEFAULT 0,
  `waived_by`      INT          NULL,
  `waive_reason`   VARCHAR(255) NULL,
  `payment_id`     INT          NULL                   COMMENT 'tbl_loan_payment ທີ່ຈ່າຍຄ່າປັບນີ້',
  `status`         TINYINT      NOT NULL DEFAULT 1     COMMENT '1 ຄ້າງ, 2 ຈ່າຍແລ້ວ, 3 ຍົກເວັ້ນ',
  `createdAt`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_penalty_loan` (`loan_id`, `installment_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 9. ເກນຈັດຊັ້ນໜີ້ ແລະ ອັດຕາເງິນແຮ (ຕັ້ງຄ່າໄດ້)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_class_rule` (
  `_uuid`          INT NOT NULL AUTO_INCREMENT,
  `loan_class`     TINYINT      NOT NULL               COMMENT '1–5',
  `class_code`     CHAR(1)      NOT NULL               COMMENT 'A–E',
  `name_la`        VARCHAR(100) NOT NULL,
  `name_en`        VARCHAR(100) NULL,
  `min_days`       INT          NOT NULL DEFAULT 0     COMMENT 'ຈຳນວນວັນເລີຍກຳນົດ ຕັ້ງແຕ່',
  `max_days`       INT          NULL                   COMMENT 'ຮອດ (null = ບໍ່ມີເພດານ)',
  `provision_rate` DECIMAL(5,2) NOT NULL DEFAULT 0     COMMENT '% ຂອງຍອດຕົ້ນທຶນຄົງເຫຼືອ',
  `is_npl`         TINYINT      NOT NULL DEFAULT 0     COMMENT '1 = ນັບເປັນໜີ້ບໍ່ເກີດດອກອອກຜົນ (NPL)',
  `createdAt`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  UNIQUE KEY `uq_loan_class_rule` (`loan_class`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ຄ່າຕົວຢ່າງ — ສະເພາະຕອນຕາຕະລາງຍັງຫວ່າງ.
-- ** ຈຳນວນວັນ ແລະ ອັດຕາເງິນແຮລຸ່ມນີ້ເປັນຕົວຢ່າງເທົ່ານັ້ນ: ກວດກັບລະບຽບຂອງ ທະນາຄານແຫ່ງ ສປປ ລາວ
--    ຫຼື ນະໂຍບາຍຂອງລູກຄ້າ ແລ້ວແກ້ກ່ອນໃຊ້ຈິງ **
INSERT INTO `tbl_loan_class_rule` (`loan_class`, `class_code`, `name_la`, `name_en`, `min_days`, `max_days`, `provision_rate`, `is_npl`)
SELECT * FROM (
  SELECT 1 AS c, 'A' AS k, 'ປົກກະຕິ'          AS la, 'Pass'            AS en, 0   AS mn, 29   AS mx, 1.00   AS pr, 0 AS npl UNION ALL
  SELECT 2,      'B',      'ຕ້ອງເອົາໃຈໃສ່',              'Special mention',        30,        89,         3.00,         0        UNION ALL
  SELECT 3,      'C',      'ຕ່ຳກວ່າມາດຕະຖານ',            'Substandard',            90,        179,        20.00,        1        UNION ALL
  SELECT 4,      'D',      'ສົງໄສ',                      'Doubtful',               180,       359,        50.00,        1        UNION ALL
  SELECT 5,      'E',      'ສູນເສຍ',                     'Loss',                   360,       NULL,       100.00,       1
) AS seed
WHERE NOT EXISTS (SELECT 1 FROM `tbl_loan_class_rule`);

-- -------------------------------------------------------------------------------------
-- 10. ຜົນຈັດຊັ້ນໜີ້ ແລະ ເງິນແຮ ທ້າຍເດືອນ — ແຖວລະສັນຍາຕໍ່ເດືອນ (ໃຊ້ອອກລາຍງານ PAR/NPL)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_classification` (
  `_uuid`             INT NOT NULL AUTO_INCREMENT,
  `period`            CHAR(7)      NOT NULL            COMMENT 'YYYY-MM',
  `loan_id`           INT          NOT NULL,
  `days_overdue`      INT          NOT NULL DEFAULT 0,
  `outstanding`       DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT 'ຕົ້ນທຶນຄົງເຫຼືອ ທ້າຍເດືອນ',
  `overdue_principal` DECIMAL(18,2) NOT NULL DEFAULT 0,
  `overdue_interest`  DECIMAL(18,2) NOT NULL DEFAULT 0,
  `loan_class`        TINYINT      NOT NULL DEFAULT 1,
  `provision_rate`    DECIMAL(5,2) NOT NULL DEFAULT 0,
  `provision_amount`  DECIMAL(18,2) NOT NULL DEFAULT 0,
  `entry_id`          INT          NULL                COMMENT 'ໃບບັນທຶກບັນຊີເງິນແຮຂອງເດືອນ',
  `createdAt`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  UNIQUE KEY `uq_loan_classification` (`period`, `loan_id`),
  KEY `idx_loan_classification_class` (`period`, `loan_class`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 11. ການປັບໂຄງສ້າງໜີ້ — ປ່ຽນເງື່ອນໄຂ (ອັດຕາ, ງວດ) ຂອງສັນຍາທີ່ມີບັນຫາ
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_restructure` (
  `_uuid`                INT NOT NULL AUTO_INCREMENT,
  `loan_id`              INT          NOT NULL         COMMENT 'ສັນຍາເດີມ',
  `new_loan_id`          INT          NULL             COMMENT 'ສັນຍາໃໝ່ (ຖ້າອອກສັນຍາໃໝ່ແທນ)',
  `restructure_date`     DATE         NOT NULL,
  `reason`               VARCHAR(255) NOT NULL,
  `old_outstanding`      DECIMAL(18,2) NOT NULL DEFAULT 0,
  `old_rate`             DECIMAL(9,4) NOT NULL DEFAULT 0,
  `old_term`             INT          NOT NULL DEFAULT 0,
  `capitalized_interest` DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT 'ດອກເບ້ຍຄ້າງທີ່ລວມເຂົ້າຕົ້ນທຶນໃໝ່',
  `new_rate`             DECIMAL(9,4) NOT NULL DEFAULT 0,
  `new_term`             INT          NOT NULL DEFAULT 0,
  `new_first_due_date`   DATE         NULL,
  `approved_by`          INT          NULL,
  `note`                 VARCHAR(255) NULL,
  `status`               TINYINT      NOT NULL DEFAULT 1 COMMENT '1 ໃຊ້ງານ, 2 ຍົກເລີກ',
  `created_by`           INT          NULL,
  `createdAt`            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_restructure_loan` (`loan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 12. ຕັດໜີ້ສູນ — ໜີ້ທີ່ເກັບບໍ່ໄດ້ ຕັດອອກຈາກບັນຊີ (ເກັບຄືນໄດ້ພາຍຫຼັງ → recovered_amount)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_writeoff` (
  `_uuid`            INT NOT NULL AUTO_INCREMENT,
  `loan_id`          INT          NOT NULL,
  `writeoff_date`    DATE         NOT NULL,
  `principal`        DECIMAL(18,2) NOT NULL DEFAULT 0,
  `interest`         DECIMAL(18,2) NOT NULL DEFAULT 0,
  `penalty`          DECIMAL(18,2) NOT NULL DEFAULT 0,
  `reason`           VARCHAR(255) NOT NULL,
  `approved_by`      INT          NULL,
  `entry_id`         INT          NULL                 COMMENT 'ໃບບັນທຶກບັນຊີຕັດໜີ້',
  `recovered_amount` DECIMAL(18,2) NOT NULL DEFAULT 0  COMMENT 'ຍອດທີ່ເກັບຄືນໄດ້ຫຼັງຕັດໜີ້',
  `status`           TINYINT      NOT NULL DEFAULT 1   COMMENT '1 ຕັດແລ້ວ, 2 ຍົກເລີກ',
  `created_by`       INT          NULL,
  `createdAt`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_writeoff_loan` (`loan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 13. ການຕິດຕາມທວງໜີ້ — ບັນທຶກທຸກຄັ້ງທີ່ຕິດຕໍ່ລູກຄ້າ ແລະ ການນັດຈ່າຍ
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_collection` (
  `_uuid`          INT NOT NULL AUTO_INCREMENT,
  `loan_id`        INT          NOT NULL,
  `contact_date`   DATETIME     NOT NULL,
  `method`         TINYINT      NOT NULL DEFAULT 1     COMMENT '1 ໂທ, 2 SMS, 3 ລົງຢ້ຽມ, 4 ໜັງສືທວງໜີ້, 5 ດຳເນີນຄະດີ',
  `officer_id`     INT          NULL                   COMMENT 'tbl_employee',
  `result`         TINYINT      NOT NULL DEFAULT 1     COMMENT '1 ນັດຈ່າຍ, 2 ຕິດຕໍ່ບໍ່ໄດ້, 3 ປະຕິເສດ, 4 ຈ່າຍແລ້ວ',
  `promise_date`   DATE         NULL,
  `promise_amount` DECIMAL(18,2) NOT NULL DEFAULT 0,
  `note`           VARCHAR(500) NULL,
  `created_by`     INT          NULL,
  `createdAt`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_collection_loan` (`loan_id`),
  KEY `idx_loan_collection_promise` (`promise_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -------------------------------------------------------------------------------------
-- 14. ປະຫວັດການແຈ້ງເຕືອນ (SMS / push) — ກັນສົ່ງຊ້ຳ ແລະ ກວດຍ້ອນຫຼັງໄດ້
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tbl_loan_notice` (
  `_uuid`          INT NOT NULL AUTO_INCREMENT,
  `loan_id`        INT          NOT NULL,
  `installment_no` INT          NULL,
  `notice_type`    TINYINT      NOT NULL DEFAULT 1     COMMENT '1 ເຕືອນກ່ອນຄົບກຳນົດ, 2 ເລີຍກຳນົດ, 3 ໃບແຈ້ງໜີ້',
  `channel`        TINYINT      NOT NULL DEFAULT 1     COMMENT '1 SMS, 2 push, 3 ພິມ',
  `phone`          VARCHAR(50)  NULL,
  `message`        TEXT         NULL,
  `sent_at`        DATETIME     NULL,
  `status`         TINYINT      NOT NULL DEFAULT 1     COMMENT '1 ສົ່ງສຳເລັດ, 2 ລົ້ມເຫຼວ',
  `error`          VARCHAR(255) NULL,
  `createdAt`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`_uuid`),
  KEY `idx_loan_notice_loan` (`loan_id`, `installment_no`, `notice_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================================
-- 15. ເພີ່ມຖັນໃສ່ຕາຕະລາງເດີມ — ກວດກ່ອນທຸກຖັນ (ມີແລ້ວ ຫຼື ບໍ່ມີຕາຕະລາງ = ຂ້າມ)
--     ໃຊ້ PREPARE ແທນ procedure ເພື່ອໃຫ້ລັນໄດ້ທຸກໂປຣແກຣມ (ບໍ່ຕ້ອງໃຊ້ DELIMITER)
-- =====================================================================================

-- tbl_loan: ຜູກສັນຍາກັບ ລູກຄ້າ / ຜະລິດຕະພັນ / ຄຳຮ້ອງ / ພະນັກງານ ແລະ ເງື່ອນໄຂຄ່າປັບ
SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'customer_id'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `customer_id` INT NULL AFTER `counterparty`', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'product_id'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `product_id` INT NULL AFTER `customer_id`', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'application_id'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `application_id` INT NULL AFTER `product_id`', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'officer_id'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `officer_id` INT NULL AFTER `application_id`', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'upfront_fee'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `upfront_fee` DECIMAL(18,2) NOT NULL DEFAULT 0', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'penalty_rate'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `penalty_rate` DECIMAL(9,4) NOT NULL DEFAULT 0', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'penalty_base'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `penalty_base` TINYINT NOT NULL DEFAULT 1', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'grace_days'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `grace_days` INT NOT NULL DEFAULT 0', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ຊັ້ນໜີ້ ແລະ ວັນເລີຍກຳນົດລ່າສຸດ (ອັບເດດຕອນຈັດຊັ້ນທ້າຍເດືອນ — ໃຊ້ກັ່ນຕອງໄວໃນໜ້າລາຍການ)
SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'loan_class'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `loan_class` TINYINT NOT NULL DEFAULT 1', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'days_overdue'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `days_overdue` INT NOT NULL DEFAULT 0', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ການປິດສັນຍາ: close_reason 1 ຈ່າຍຄົບ, 2 ປິດກ່ອນກຳນົດ, 3 ປັບໂຄງສ້າງ (ໄປສັນຍາໃໝ່), 4 ຕັດໜີ້ສູນ
SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'closed_date'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `closed_date` DATE NULL', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan' AND COLUMN_NAME = 'close_reason'),
  'ALTER TABLE `tbl_loan` ADD COLUMN `close_reason` TINYINT NULL', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- tbl_loan_payment: ຄ່າປັບທີ່ຮັບ ແລະ ປະເພດການຈ່າຍ (1 ຕາມງວດ, 2 ຈ່າຍລ່ວງໜ້າບາງສ່ວນ, 3 ປິດບັນຊີກ່ອນກຳນົດ)
SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan_payment')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan_payment' AND COLUMN_NAME = 'penalty'),
  'ALTER TABLE `tbl_loan_payment` ADD COLUMN `penalty` DECIMAL(18,2) NOT NULL DEFAULT 0 AFTER `fee`', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan_payment')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_loan_payment' AND COLUMN_NAME = 'payment_type'),
  'ALTER TABLE `tbl_loan_payment` ADD COLUMN `payment_type` TINYINT NOT NULL DEFAULT 1 AFTER `penalty`', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- tbl_account_setting: ສະວິດເປີດ/ປິດ ລະບົບສິນເຊື່ອ ຕໍ່ບໍລິສັດ (0 = ປິດ, ເມນູສິນເຊື່ອບໍ່ຂຶ້ນ)
SELECT IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_account_setting')
  AND NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_account_setting' AND COLUMN_NAME = 'use_credit'),
  'ALTER TABLE `tbl_account_setting` ADD COLUMN `use_credit` TINYINT NOT NULL DEFAULT 0', 'DO 0') INTO @sql;
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- =====================================================================================
-- 16. ບັນຊີໃໝ່ໃນຜັງບັນຊີ — ໃສ່ສະເພາະລະຫັດທີ່ຍັງບໍ່ມີ ແລະ ມີບັນຊີຫົວແລ້ວ (ຄື ensureLaterAccounts ໃນ glSeed.ts)
--     ** ຖ້າລູກຄ້າໃຊ້ລະຫັດເຫຼົ່ານີ້ໄປແລ້ວສຳລັບຢ່າງອື່ນ ຈະຖືກຂ້າມ — ກວດກ່ອນຜູກໃສ່ຜະລິດຕະພັນ **
-- =====================================================================================
INSERT INTO `tbl_chart_account`
  (`account_code`, `name_la`, `name_en`, `name_cn`, `parent_id`, `account_group`, `account_type`, `normal_side`, `is_postable`, `is_system`, `status`, `createdAt`, `updatedAt`)
SELECT n.code, n.la, n.en, n.cn, p.`_uuid`, n.grp, n.typ, n.side, 1, 0, 1, NOW(), NOW()
FROM (
  -- ເງິນແຮໜີ້ສົງໄສຈະສູນ: ບັນຊີຫັກຊັບສິນ (ຝັ່ງ ມີ) ໃຕ້ຊັບສິນໝູນວຽນ
  SELECT '1186' AS code, 'ເງິນແຮໜີ້ສົງໄສຈະສູນ (ເງິນໃຫ້ກູ້)' AS la, 'Allowance for loan losses' AS en, '贷款损失准备' AS cn, '1100' AS parent, 1 AS grp, 'CURRENT_ASSET' AS typ, 2 AS side UNION ALL
  SELECT '4230', 'ລາຍຮັບຄ່າທຳນຽມສິນເຊື່ອ',          'Loan fee income',                 '贷款手续费收入',   '4200', 4, 'OTHER_INCOME',  2 UNION ALL
  SELECT '4240', 'ລາຍຮັບຄ່າປັບຊ້າ',                  'Late payment penalty income',     '逾期罚息收入',     '4200', 4, 'OTHER_INCOME',  2 UNION ALL
  SELECT '4250', 'ລາຍຮັບຈາກໜີ້ທີ່ຕັດສູນແລ້ວເກັບຄືນໄດ້', 'Recovery of written-off loans',   '已核销贷款收回',   '4200', 4, 'OTHER_INCOME',  2 UNION ALL
  SELECT '5250', 'ຄ່າໃຊ້ຈ່າຍເງິນແຮໜີ້ສົງໄສຈະສູນ',     'Loan loss provision expense',     '贷款损失准备费用', '5200', 5, 'OTHER_EXPENSE', 1
) AS n
JOIN `tbl_chart_account` p ON p.`account_code` = n.parent
WHERE NOT EXISTS (SELECT 1 FROM `tbl_chart_account` x WHERE x.`account_code` = n.code);

-- ສຳເລັດ. ກວດຜົນ:
--   SHOW TABLES LIKE 'tbl_loan%';
--   SELECT * FROM tbl_loan_class_rule;
--   SELECT account_code, name_la FROM tbl_chart_account WHERE account_code IN ('1186','4230','4240','4250','5250');
