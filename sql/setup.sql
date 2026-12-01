-- ============================================================================
-- Customer 360 and Next Best Action: Snowflake setup
-- Synthetic data, illustrative scores. Not a credit, marketing-compliance or
-- fair-lending review: offer eligibility and fair-lending review stay with the bank.
-- ============================================================================
-- Run top to bottom in a Snowsight SQL worksheet. No edits or find-and-replace.
-- Measured on XSMALL (November 2026): 4.5 minutes, about 0.1 warehouse credits plus about
-- 1.2 AI credits for AI_CLASSIFY over 2,713 service notes. Details: README "Expected cost and time".
--
-- Requires: ACCOUNTADMIN (or USERADMIN + SECURITYADMIN + SYSADMIN) to create the
-- roles, warehouse and database. Enterprise Edition for Dynamic Data Masking.
-- Cortex AI (AI_CLASSIFY, AI_COMPLETE), Cortex Analyst and Cortex Agents in your
-- region or with cross-region inference enabled. Model explainability
-- (`explain`) is a Preview feature.
--
-- Creates (sql/cleanup.sql drops all of it); changes nothing that already exists:
--   roles      C360_ROLE (owns the pipeline), C360_BANKER_ROLE (sees PII),
--              C360_MARKETING_ROLE (PII masked)
--   warehouse  C360_WH  XSMALL, AUTO_SUSPEND = 60
--   database   CUSTOMER_360_NBA with schemas RAW, FEATURES, ML, APP
--   RAW        HOUSEHOLDS, CUSTOMERS, ACCOUNTS, BALANCES_MONTHLY, TRANSACTIONS,
--              DIGITAL_SESSIONS, CAMPAIGN_TOUCHES, SERVICE_INTERACTIONS, OFFERS,
--              SERVICE_NOTES_AI (AI_CLASSIFY output), generator function C360_U
--   FEATURES   Dynamic Tables HOUSEHOLD_MONTHLY and CUSTOMER_PROFIT_MONTHLY;
--              Feature Store entity HOUSEHOLD and feature view HOUSEHOLD_SIGNALS
--   ML         models CHURN_MODEL and PROPENSITY_MODEL, procedures TRAIN_MODELS,
--              SCORE_HOUSEHOLDS, RESCORE_HOUSEHOLD, tables MODEL_EVAL, HOUSEHOLD_SCORES
--   APP        views for the app, semantic view C360_SV, agent C360_AGENT,
--              tables NBA_ACTIONS and AI_SUMMARIES, masking policies
-- ============================================================================

-- --------------------------------------------------------------------------
-- 0. Account level: three roles, nothing else
-- --------------------------------------------------------------------------
USE ROLE ACCOUNTADMIN;
CREATE ROLE IF NOT EXISTS C360_ROLE COMMENT = 'Customer 360 example: owns only objects in CUSTOMER_360_NBA';
CREATE ROLE IF NOT EXISTS C360_BANKER_ROLE COMMENT = 'Customer 360 example: relationship banker (sees customer PII)';
CREATE ROLE IF NOT EXISTS C360_MARKETING_ROLE COMMENT = 'Customer 360 example: marketing analyst (PII masked)';
GRANT ROLE C360_ROLE TO ROLE SYSADMIN;
GRANT ROLE C360_BANKER_ROLE TO ROLE C360_ROLE;
GRANT ROLE C360_MARKETING_ROLE TO ROLE C360_ROLE;
SET my_user = CURRENT_USER();
GRANT ROLE C360_ROLE TO USER IDENTIFIER($my_user);
GRANT ROLE C360_BANKER_ROLE TO USER IDENTIFIER($my_user);
GRANT ROLE C360_MARKETING_ROLE TO USER IDENTIFIER($my_user);
GRANT DATABASE ROLE SNOWFLAKE.CORTEX_USER TO ROLE C360_ROLE;
GRANT DATABASE ROLE SNOWFLAKE.CORTEX_USER TO ROLE C360_BANKER_ROLE;
GRANT DATABASE ROLE SNOWFLAKE.CORTEX_USER TO ROLE C360_MARKETING_ROLE;

USE ROLE SYSADMIN;
CREATE WAREHOUSE IF NOT EXISTS C360_WH
  WAREHOUSE_SIZE = XSMALL AUTO_SUSPEND = 60 AUTO_RESUME = TRUE INITIALLY_SUSPENDED = TRUE
  COMMENT = 'Customer 360 and Next Best Action example';
CREATE DATABASE IF NOT EXISTS CUSTOMER_360_NBA COMMENT = 'Customer 360 and Next Best Action example (synthetic data)';
GRANT OWNERSHIP ON DATABASE CUSTOMER_360_NBA TO ROLE C360_ROLE COPY CURRENT GRANTS;
GRANT USAGE, OPERATE ON WAREHOUSE C360_WH TO ROLE C360_ROLE;
GRANT USAGE ON WAREHOUSE C360_WH TO ROLE C360_BANKER_ROLE;
GRANT USAGE ON WAREHOUSE C360_WH TO ROLE C360_MARKETING_ROLE;

-- Masking policies are applied by the schema owner (C360_ROLE); no account-level grant needed.
USE ROLE C360_ROLE;
USE WAREHOUSE C360_WH;
CREATE SCHEMA IF NOT EXISTS CUSTOMER_360_NBA.RAW;
CREATE SCHEMA IF NOT EXISTS CUSTOMER_360_NBA.FEATURES;
CREATE SCHEMA IF NOT EXISTS CUSTOMER_360_NBA.ML;
CREATE SCHEMA IF NOT EXISTS CUSTOMER_360_NBA.APP;
USE SCHEMA CUSTOMER_360_NBA.RAW;

-- --------------------------------------------------------------------------
-- 1. Seeded generator. C360_U(id, k) is a deterministic number in [0, 1):
--    every run produces the same households, balances and stories.
--    Months 1..12 are December 2025 to November 2026; the as-of date is 2026-11-30.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION C360_X(ID NUMBER, K NUMBER) RETURNS NUMBER AS
  'MOD(ID * 2654435761 + K * 40503 + 12345, 2147483647)';
CREATE OR REPLACE FUNCTION C360_Y(ID NUMBER, K NUMBER) RETURNS NUMBER AS
  'MOD(C360_X(ID, K) * C360_X(ID, K) + 7 * K + 1, 2147483647)';
CREATE OR REPLACE FUNCTION C360_U(ID NUMBER, K NUMBER) RETURNS FLOAT AS
  'MOD(C360_Y(ID, K) * C360_Y(ID, K) + ID, 2147483647)::FLOAT / 2147483647';

CREATE OR REPLACE TABLE MONTHS AS
SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS M,
       DATEADD(MONTH, ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1, '2025-12-01'::DATE) AS MONTH_START
FROM TABLE(GENERATOR(ROWCOUNT => 12));

-- Household traits used only by the generator (dropped at the end of section 2).
-- Planted stories: 417 (falling balances + outside brokerage), 1208 (unprofitable
-- customer in a top-decile household), 2031 (one of the "Mass market, under 35"
-- households sent the same card offer six times), 3150 (new payroll + home-purchase spend).
CREATE OR REPLACE TEMPORARY TABLE GEN_HH AS
WITH g AS (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS N FROM TABLE(GENERATOR(ROWCOUNT => 4000))),
base AS (
  SELECT N,
    CASE N WHEN 417 THEN 'Mass affluent' WHEN 1208 THEN 'Affluent' WHEN 2031 THEN 'Mass market' WHEN 3150 THEN 'Mass affluent'
      ELSE CASE WHEN C360_U(N, 1) < 0.46 THEN 'Mass market' WHEN C360_U(N, 1) < 0.78 THEN 'Mass affluent'
                WHEN C360_U(N, 1) < 0.93 THEN 'Affluent' ELSE 'Small business owner' END END AS SEGMENT,
    CASE N WHEN 417 THEN 52 WHEN 1208 THEN 46 WHEN 2031 THEN 27 WHEN 3150 THEN 31 ELSE 22 + FLOOR(C360_U(N, 4) * 58) END AS AGE,
    CASE N WHEN 417 THEN 2 WHEN 1208 THEN 2 WHEN 2031 THEN 1 WHEN 3150 THEN 2
      ELSE 1 + IFF(C360_U(N, 6) < 0.55, 1, 0) + IFF(C360_U(N, 6) < 0.22, 1, 0) END AS MEMBERS,
    GET(ARRAY_CONSTRUCT('Northeast', 'Southeast', 'Midwest', 'Southwest', 'West'), FLOOR(C360_U(N, 2) * 5)::INT)::STRING AS REGION,
    CASE N WHEN 417 THEN 14 WHEN 1208 THEN 11 WHEN 2031 THEN 3 WHEN 3150 THEN 6 ELSE 1 + FLOOR(C360_U(N, 3) * 24) END AS TENURE_YEARS,
    C360_U(N, 7) AS U_CHURN, 0.4 + 1.2 * C360_U(N, 8) AS WEALTH
  FROM g),
t AS (
  SELECT b.*,
    CASE SEGMENT WHEN 'Mass market' THEN 0.09 WHEN 'Mass affluent' THEN 0.07 WHEN 'Affluent' THEN 0.05 ELSE 0.08 END AS P_CHURN,
    CASE SEGMENT WHEN 'Mass market' THEN 0 WHEN 'Mass affluent' THEN 1 WHEN 'Affluent' THEN 2 ELSE 3 END AS SEG_I
  FROM base b)
SELECT t.*,
  IFF(N IN (417, 1208, 2031, 3150) OR U_CHURN >= P_CHURN, NULL, 7 + FLOOR(C360_U(N, 9) * 6)) AS CHURN_M,
  IFF(N = 417 OR (N NOT IN (1208, 2031, 3150) AND U_CHURN >= P_CHURN AND U_CHURN < P_CHURN + 0.045), 1, 0) AS RISK_NOW,
  -- products already held in December 2025
  1 AS H_CHECKING,
  IFF(N IN (417, 1208, 3150) OR (N <> 2031 AND C360_U(N, 12) < GET(ARRAY_CONSTRUCT(0.45, 0.7, 0.85, 0.6), SEG_I::INT)), 1, 0) AS H_SAVINGS,
  IFF(N = 1208 OR (N NOT IN (417, 2031, 3150) AND C360_U(N, 13) < GET(ARRAY_CONSTRUCT(0.05, 0.2, 0.4, 0.15), SEG_I::INT)), 1, 0) AS H_CD,
  IFF(N IN (417, 1208, 3150) OR (N <> 2031 AND C360_U(N, 14) < 0.5), 1, 0) AS H_CARD,
  IFF(N = 1208 OR (N NOT IN (417, 2031, 3150) AND C360_U(N, 15) < GET(ARRAY_CONSTRUCT(0.15, 0.3, 0.4, 0.25), SEG_I::INT)), 1, 0) AS H_MORTGAGE,
  IFF(N NOT IN (417, 1208, 2031, 3150) AND C360_U(N, 16) < 0.15, 1, 0) AS H_AUTO,
  IFF(N = 417 OR (N NOT IN (1208, 2031, 3150) AND C360_U(N, 17) < 0.65), 1, 0) AS BROKER,
  -- noise: 30% of leaving households give no warning; 7% of staying households dip for two months and recover
  IFF(N = 417 OR C360_U(N, 130) < 0.7, 1, 0) AS CHURN_SIGNAL,
  IFF(N NOT IN (417, 1208, 2031, 3150) AND C360_U(N, 131) < 0.07, 2 + FLOOR(C360_U(N, 132) * 9), NULL) AS DIP_M
FROM t;

-- Buying intent per product: a signal shows up in month I-1..I, and 60% open the product in month I+1.
-- CD intent shows as visits to the CD rates page, savings intent as a checking-balance surge, card intent
-- as large debit travel spend, auto intent as a dealership deposit, mortgage intent as a life event
-- (new payroll deposit, then home inspection, title and moving spend).
CREATE OR REPLACE TEMPORARY TABLE GEN_INTENT AS
WITH p AS (
  SELECT COLUMN1 AS PRODUCT, COLUMN2 AS PI, COLUMN3 AS RATE FROM VALUES
    ('CD', 1, 0.12), ('SAVINGS', 2, 0.10), ('CARD', 3, 0.10), ('AUTO', 4, 0.07), ('MORTGAGE', 5, 0.06))
SELECT h.N, p.PRODUCT, p.PI,
  -- 35% of openings come with no visible signal (INTENT_M is NULL)
  CASE WHEN h.N = 3150 AND p.PRODUCT = 'MORTGAGE' THEN 11
       WHEN C360_U(h.N, 135 + p.PI) < 0.65 THEN 3 + FLOOR(C360_U(h.N, 40 + p.PI) * 10) END AS INTENT_M,
  CASE WHEN h.N = 3150 THEN NULL
       WHEN C360_U(h.N, 50 + p.PI) < 0.6 AND 3 + FLOOR(C360_U(h.N, 40 + p.PI) * 10) + 1 <= 12
       THEN 3 + FLOOR(C360_U(h.N, 40 + p.PI) * 10) + 1 END AS ACQ_M
FROM GEN_HH h JOIN p
WHERE h.CHURN_M IS NULL AND h.RISK_NOW = 0
  AND ((h.N = 3150 AND p.PRODUCT = 'MORTGAGE')
       OR (h.N NOT IN (417, 1208, 2031, 3150) AND C360_U(h.N, 30 + p.PI) < p.RATE
           AND CASE p.PRODUCT WHEN 'CD' THEN h.H_CD WHEN 'SAVINGS' THEN h.H_SAVINGS WHEN 'CARD' THEN h.H_CARD
                              WHEN 'AUTO' THEN h.H_AUTO ELSE h.H_MORTGAGE END = 0));

-- --------------------------------------------------------------------------
-- 2. Raw tables
-- --------------------------------------------------------------------------
CREATE OR REPLACE TABLE HOUSEHOLDS AS
SELECT 'H' || LPAD(N, 5, '0') AS HOUSEHOLD_ID,
  CASE N WHEN 417 THEN 'Whitfield' WHEN 1208 THEN 'Raman' WHEN 2031 THEN 'Delgado' WHEN 3150 THEN 'Okafor'
    ELSE GET(ARRAY_CONSTRUCT('Abbott','Bauer','Castillo','Dunn','Ellison','Farrow','Gallo','Hayes','Ibarra','Jensen','Kowalski','Lindqvist',
      'Moreau','Nakamura','Oduya','Petrov','Quinn','Rinaldi','Sato','Tran','Underwood','Vance','Wexler','Yilmaz','Zhou','Albright','Brennan',
      'Coleman','Diaz','Engel','Fischer','Grant','Holloway','Iyer','Jovanovic','Keane','Lam','Mendes','Novak','Ortiz','Park','Reyes','Sandoval',
      'Thorne','Ueda','Varga','Walsh','Xu','Young','Zamora','Baptiste','Chen','Dovey','Esposito','Faulkner','Greer','Haddad','Ishikawa','Kaur','Lowell'),
      FLOOR(C360_U(N, 5) * 60)::INT)::STRING END AS FAMILY_NAME,
  SEGMENT, SEGMENT || ' · ' || CASE WHEN AGE < 35 THEN 'under 35' WHEN AGE < 55 THEN '35 to 54' ELSE '55 and over' END AS MARKETING_SEGMENT,
  REGION, TENURE_YEARS, MEMBERS
FROM GEN_HH;

CREATE OR REPLACE TABLE CUSTOMERS AS
WITH mem AS (SELECT h.*, m.VALUE::NUMBER AS MEMBER FROM GEN_HH h, LATERAL FLATTEN(ARRAY_CONSTRUCT(1, 2, 3)) m WHERE m.VALUE::NUMBER <= h.MEMBERS)
SELECT 'C' || LPAD(m.N * 10 + m.MEMBER, 6, '0') AS CUSTOMER_ID, 'H' || LPAD(m.N, 5, '0') AS HOUSEHOLD_ID, m.MEMBER = 1 AS IS_PRIMARY,
  CASE WHEN m.N = 417 AND m.MEMBER = 1 THEN 'Daniel' WHEN m.N = 417 THEN 'Renee'
       WHEN m.N = 1208 AND m.MEMBER = 1 THEN 'Arjun' WHEN m.N = 1208 THEN 'Priya'
       WHEN m.N = 2031 THEN 'Marisol' WHEN m.N = 3150 AND m.MEMBER = 1 THEN 'Chidi' WHEN m.N = 3150 THEN 'Ada'
       ELSE GET(ARRAY_CONSTRUCT('Avery','Blake','Camila','Dev','Elena','Farah','Gabriel','Hana','Isaac','Jade','Kofi','Leah','Mateo','Nina',
         'Omar','Paige','Rafael','Sana','Theo','Uma','Victor','Willa','Yusuf','Zara','Aaron','Bianca','Caleb','Dina','Ethan','Fiona',
         'Grace','Hugo','Ines','Jonah','Kira','Luis','Maya','Noah','Olivia','Pavel','Rosa','Samir','Tessa','Vera','Wes','Yara','Zane',
         'Alma','Bruno','Cleo'), FLOOR(C360_U(m.N * 10 + m.MEMBER, 18) * 50)::INT)::STRING END AS FIRST_NAME,
  hh.FAMILY_NAME AS LAST_NAME,
  IFF(m.MEMBER = 1, m.AGE, GREATEST(19, m.AGE + IFF(m.MEMBER = 2, -3 + FLOOR(C360_U(m.N, 19) * 6), -m.AGE + 18 + FLOOR(C360_U(m.N, 20) * 6)))) AS AGE,
  DATEADD(DAY, -FLOOR(C360_U(m.N * 10 + m.MEMBER, 21) * 360),
          DATEADD(YEAR, -IFF(m.MEMBER = 1, m.AGE, GREATEST(19, m.AGE - 3)), '2026-11-30'::DATE)) AS DATE_OF_BIRTH,
  -- Email and phone are seeded but not built from the name or household ID: a salted member number goes
  -- through C360_U with keys used nowhere else, so a role that sees those fields can't read them back
  -- to a household. 555-0100..0199 is reserved for fiction.
  'client.' || LPAD(FLOOR(C360_U((m.N * 10 + m.MEMBER) * 7 + 90001, 900) * 1e10)::NUMBER, 10, '0') || '@example.com' AS EMAIL,
  '(' || (201 + FLOOR(C360_U((m.N * 10 + m.MEMBER) * 7 + 90001, 901) * 700)::INT) || ') 555-01'
      || LPAD(FLOOR(C360_U((m.N * 10 + m.MEMBER) * 7 + 90001, 902) * 100)::INT, 2, '0') AS PHONE
FROM mem m JOIN HOUSEHOLDS hh ON hh.HOUSEHOLD_ID = 'H' || LPAD(m.N, 5, '0');

-- One account per product per household; savings and CD belong to the second member in half of the
-- two-person households. Household 1208: Priya holds only a low-balance checking account.
CREATE OR REPLACE TEMPORARY TABLE GEN_ACCT AS
WITH prod AS (
  SELECT COLUMN1 AS PRODUCT, COLUMN2 AS PI FROM VALUES ('CHECKING', 0), ('CD', 1), ('SAVINGS', 2), ('CARD', 3), ('AUTO', 4), ('MORTGAGE', 5)),
held AS (
  SELECT h.N, p.PRODUCT, p.PI,
    CASE p.PRODUCT WHEN 'CHECKING' THEN h.H_CHECKING WHEN 'CD' THEN h.H_CD WHEN 'SAVINGS' THEN h.H_SAVINGS WHEN 'CARD' THEN h.H_CARD
                   WHEN 'AUTO' THEN h.H_AUTO ELSE h.H_MORTGAGE END AS HELD, i.ACQ_M
  FROM GEN_HH h JOIN prod p LEFT JOIN GEN_INTENT i ON i.N = h.N AND i.PRODUCT = p.PRODUCT)
SELECT N, PRODUCT, PI, 1 AS MEMBER_NO, IFF(HELD = 1, 0, ACQ_M) AS OPEN_M FROM held WHERE HELD = 1 OR ACQ_M IS NOT NULL
UNION ALL
SELECT N, 'CHECKING', 0, 2, 0 FROM GEN_HH WHERE MEMBERS >= 2 AND (N = 1208 OR C360_U(N, 22) < 0.5);

CREATE OR REPLACE TABLE ACCOUNTS AS
SELECT 'A' || LPAD(a.N * 100 + a.PI * 10 + a.MEMBER_NO, 8, '0') AS ACCOUNT_ID,
  'C' || LPAD(a.N * 10 + IFF(a.PRODUCT IN ('SAVINGS', 'CD') AND h.MEMBERS >= 2 AND C360_U(a.N, 23) < 0.5 AND a.N <> 1208, 2, a.MEMBER_NO), 6, '0') AS CUSTOMER_ID,
  'H' || LPAD(a.N, 5, '0') AS HOUSEHOLD_ID, a.PRODUCT,
  IFF(a.OPEN_M = 0, DATEADD(MONTH, -12 * LEAST(h.TENURE_YEARS, 1 + FLOOR(C360_U(a.N, 24 + a.PI) * h.TENURE_YEARS)), '2025-12-01'::DATE),
      DATEADD(MONTH, a.OPEN_M - 1, '2025-12-01'::DATE)) AS OPEN_DATE,
  IFF(h.CHURN_M IS NOT NULL AND a.PRODUCT IN ('CHECKING', 'SAVINGS', 'CD', 'CARD'), DATEADD(MONTH, h.CHURN_M - 1, '2025-12-15'::DATE), NULL) AS CLOSE_DATE,
  CASE a.PRODUCT WHEN 'SAVINGS' THEN 0.0350 WHEN 'CD' THEN 0.0410 WHEN 'CARD' THEN 0.2190 WHEN 'MORTGAGE' THEN 0.0615 WHEN 'AUTO' THEN 0.0679 ELSE 0.0005 END AS RATE
FROM GEN_ACCT a JOIN GEN_HH h ON h.N = a.N;

-- Month-end balances. Deposits fall 30% a month from three months before a household leaves, and 22% a
-- month from September 2026 for the households at risk now (story 1 is one of them).
CREATE OR REPLACE TABLE BALANCES_MONTHLY AS
WITH a AS (
  SELECT ac.*, TO_NUMBER(SUBSTR(ac.HOUSEHOLD_ID, 2)) AS N, h.SEG_I, h.WEALTH, h.CHURN_M, h.RISK_NOW, h.CHURN_SIGNAL, h.DIP_M,
         CASE ac.PRODUCT WHEN 'CHECKING' THEN 0 WHEN 'CD' THEN 1 WHEN 'SAVINGS' THEN 2 WHEN 'CARD' THEN 3 WHEN 'AUTO' THEN 4 ELSE 5 END AS PI,
         RIGHT(ac.ACCOUNT_ID, 1)::NUMBER AS MEMBER_NO,
         si.INTENT_M AS SAV_INTENT_M
  FROM ACCOUNTS ac JOIN GEN_HH h ON h.N = TO_NUMBER(SUBSTR(ac.HOUSEHOLD_ID, 2))
  LEFT JOIN GEN_INTENT si ON si.N = h.N AND si.PRODUCT = 'SAVINGS'),
b AS (
  SELECT a.*, mo.M, mo.MONTH_START,
    CASE
      WHEN a.N = 1208 AND a.PRODUCT = 'CHECKING' AND a.MEMBER_NO = 2 THEN 900
      WHEN a.N = 1208 AND a.PRODUCT = 'CHECKING' THEN 14000
      WHEN a.N = 1208 AND a.PRODUCT = 'SAVINGS' THEN 118000
      WHEN a.N = 1208 AND a.PRODUCT = 'CD' THEN 80000
      WHEN a.N = 1208 AND a.PRODUCT = 'MORTGAGE' THEN 422000
      WHEN a.N = 1208 AND a.PRODUCT = 'CARD' THEN 4200
      WHEN a.N = 417 AND a.PRODUCT = 'CHECKING' THEN 21000
      WHEN a.N = 417 AND a.PRODUCT = 'SAVINGS' THEN 96000
      WHEN a.MEMBER_NO = 2 THEN 1200 * a.WEALTH
      ELSE a.WEALTH * CASE a.PRODUCT
        WHEN 'CHECKING' THEN GET(ARRAY_CONSTRUCT(3200, 9000, 24000, 17000), a.SEG_I::INT)
        WHEN 'SAVINGS' THEN GET(ARRAY_CONSTRUCT(4500, 28000, 85000, 38000), a.SEG_I::INT)
        WHEN 'CD' THEN GET(ARRAY_CONSTRUCT(12000, 38000, 110000, 55000), a.SEG_I::INT)
        WHEN 'CARD' THEN GET(ARRAY_CONSTRUCT(1600, 2600, 3800, 4400), a.SEG_I::INT)
        WHEN 'MORTGAGE' THEN GET(ARRAY_CONSTRUCT(160000, 260000, 420000, 310000), a.SEG_I::INT)
        ELSE 21000 END END AS BASE_BAL
  FROM a JOIN MONTHS mo ON mo.MONTH_START >= DATE_TRUNC(MONTH, a.OPEN_DATE)
   AND (a.CLOSE_DATE IS NULL OR mo.MONTH_START < DATE_TRUNC(MONTH, a.CLOSE_DATE)))
SELECT ACCOUNT_ID, CUSTOMER_ID, HOUSEHOLD_ID, PRODUCT, LAST_DAY(MONTH_START) AS MONTH_END,
  ROUND(BASE_BAL
    * CASE WHEN PRODUCT IN ('MORTGAGE', 'AUTO') THEN 1 - IFF(PRODUCT = 'AUTO', 0.018, 0.004) * M
           ELSE 1 + 0.12 * (C360_U(N * 100 + M, 70 + PI) - 0.5) END
    * CASE WHEN PRODUCT IN ('CHECKING', 'SAVINGS', 'CD') AND CHURN_M IS NOT NULL AND CHURN_SIGNAL = 1 AND M >= CHURN_M - 3 THEN POWER(0.7, M - CHURN_M + 4)
           WHEN PRODUCT IN ('CHECKING', 'SAVINGS', 'CD') AND DIP_M IS NOT NULL AND M BETWEEN DIP_M AND DIP_M + 1 THEN 0.8
           WHEN PRODUCT IN ('CHECKING', 'SAVINGS', 'CD') AND RISK_NOW = 1 AND M >= 10 THEN POWER(0.78, M - 9)
           ELSE 1 END
    * IFF(PRODUCT = 'CHECKING' AND MEMBER_NO = 1 AND M BETWEEN SAV_INTENT_M - 1 AND SAV_INTENT_M, 2.2, 1)
  , 2) AS BALANCE
FROM b;

-- Categorized transactions on each household's primary checking and card accounts.
-- Signals: outside-brokerage card spend for leaving households, a new payroll source and
-- home-purchase spend before a mortgage, dealership deposits before an auto loan, and
-- large debit travel spend before a card.
CREATE OR REPLACE TABLE TRANSACTIONS AS
WITH hm AS (
  SELECT h.*, mo.M, mo.MONTH_START, ck.ACCOUNT_ID AS CK_ACCT, ck.CUSTOMER_ID AS CK_CUST, cd.ACCOUNT_ID AS CARD_ACCT,
    im.INTENT_M AS MORT_I, ia.INTENT_M AS AUTO_I, ic.INTENT_M AS CARD_I
  FROM GEN_HH h JOIN MONTHS mo
  JOIN ACCOUNTS ck ON ck.HOUSEHOLD_ID = 'H' || LPAD(h.N, 5, '0') AND ck.PRODUCT = 'CHECKING' AND RIGHT(ck.ACCOUNT_ID, 1) = '1'
   AND mo.MONTH_START >= DATE_TRUNC(MONTH, ck.OPEN_DATE) AND (ck.CLOSE_DATE IS NULL OR mo.MONTH_START < DATE_TRUNC(MONTH, ck.CLOSE_DATE))
  LEFT JOIN ACCOUNTS cd ON cd.HOUSEHOLD_ID = ck.HOUSEHOLD_ID AND cd.PRODUCT = 'CARD' AND mo.MONTH_START >= DATE_TRUNC(MONTH, cd.OPEN_DATE)
   AND (cd.CLOSE_DATE IS NULL OR mo.MONTH_START < DATE_TRUNC(MONTH, cd.CLOSE_DATE))
  LEFT JOIN GEN_INTENT im ON im.N = h.N AND im.PRODUCT = 'MORTGAGE'
  LEFT JOIN GEN_INTENT ia ON ia.N = h.N AND ia.PRODUCT = 'AUTO'
  LEFT JOIN GEN_INTENT ic ON ic.N = h.N AND ic.PRODUCT = 'CARD'),
tpl AS (
  SELECT COLUMN1 AS T, COLUMN2 AS CATEGORY, COLUMN3 AS MERCHANT, COLUMN4 AS BASE_AMT, COLUMN5 AS ON_CARD, COLUMN6 AS DAY FROM VALUES
    (1, 'Payroll deposit', 'Payroll ACH · employer 1', 2600, FALSE, 1), (2, 'Payroll deposit', 'Payroll ACH · employer 1', 2600, FALSE, 15),
    (3, 'Payroll deposit', 'Payroll ACH · employer 2', 3400, FALSE, 1), (4, 'Payroll deposit', 'Payroll ACH · employer 2', 3400, FALSE, 15),
    (5, 'Groceries', 'Grocery stores', -410, TRUE, 6), (6, 'Dining', 'Restaurants', -180, TRUE, 12), (7, 'Utilities', 'Utility bill pay', -240, FALSE, 20),
    (8, 'Fuel and transit', 'Fuel stations', -130, TRUE, 9), (9, 'Shopping', 'Online retail', -260, TRUE, 18), (10, 'Rent or mortgage', 'Housing payment', -1700, FALSE, 3),
    (11, 'Investments · outside brokerage', 'Outside brokerage (card)', -2400, TRUE, 22),
    (12, 'Home purchase', 'Home inspection service', -650, FALSE, 8), (13, 'Home purchase', 'Title and escrow deposit', -3500, FALSE, 19),
    (14, 'Home purchase', 'Moving services', -1200, FALSE, 27), (15, 'Auto', 'Auto dealership deposit', -1000, FALSE, 14),
    (16, 'Travel', 'Airlines and hotels', -1900, FALSE, 11))
SELECT hm.*, tpl.*
FROM hm JOIN tpl
WHERE CASE tpl.T
  WHEN 1 THEN NOT (hm.N = 3150 AND hm.M >= 11) WHEN 2 THEN NOT (hm.N = 3150 AND hm.M >= 11)
  WHEN 3 THEN hm.N = 3150 AND hm.M >= 11 OR (hm.MORT_I IS NOT NULL AND hm.M >= hm.MORT_I - 1 AND C360_U(hm.N, 60) < 0.6)
  WHEN 4 THEN hm.N = 3150 AND hm.M >= 11 OR (hm.MORT_I IS NOT NULL AND hm.M >= hm.MORT_I - 1 AND C360_U(hm.N, 60) < 0.6)
  WHEN 10 THEN TRUE
  WHEN 11 THEN hm.CARD_ACCT IS NOT NULL AND hm.BROKER = 1 AND (
         (hm.CHURN_M IS NOT NULL AND hm.CHURN_SIGNAL = 1 AND hm.M BETWEEN hm.CHURN_M - 3 AND hm.CHURN_M - 1)
      OR (hm.RISK_NOW = 1 AND hm.M >= 10) OR (hm.CHURN_M IS NULL AND hm.RISK_NOW = 0 AND C360_U(hm.N * 100 + hm.M, 61) < 0.01))
  WHEN 12 THEN hm.MORT_I IS NOT NULL AND hm.M = hm.MORT_I - 1
  WHEN 13 THEN hm.MORT_I IS NOT NULL AND hm.M = hm.MORT_I
  WHEN 14 THEN hm.MORT_I IS NOT NULL AND hm.M = hm.MORT_I
  WHEN 15 THEN hm.AUTO_I IS NOT NULL AND hm.M = hm.AUTO_I
  WHEN 16 THEN (hm.CARD_I IS NOT NULL AND hm.M BETWEEN hm.CARD_I - 1 AND hm.CARD_I) OR C360_U(hm.N * 100 + hm.M, 62) < 0.04
  ELSE NOT tpl.ON_CARD OR hm.CARD_ACCT IS NULL OR C360_U(hm.N * 100 + hm.M, 63 + tpl.T) < 0.5 END
  AND NOT (tpl.T = 10 AND hm.H_MORTGAGE = 1);

CREATE OR REPLACE TABLE TRANSACTIONS AS
SELECT 'T' || LPAD(ROW_NUMBER() OVER (ORDER BY N, M, T), 8, '0') AS TRANSACTION_ID,
  IFF(ON_CARD AND CARD_ACCT IS NOT NULL, CARD_ACCT, CK_ACCT) AS ACCOUNT_ID, CK_CUST AS CUSTOMER_ID, 'H' || LPAD(N, 5, '0') AS HOUSEHOLD_ID,
  DATEADD(DAY, DAY - 1, MONTH_START) AS TXN_DATE, CATEGORY, MERCHANT,
  ROUND(BASE_AMT * WEALTH * (0.8 + 0.4 * C360_U(N * 100 + M, 80 + T)) * IFF(T IN (11, 13) AND N = 417, 2.6, 1)
        * IFF(T <= 4, CASE SEG_I WHEN 0 THEN 0.8 WHEN 1 THEN 1.3 WHEN 2 THEN 2.2 ELSE 1.8 END, 1), 2) AS AMOUNT
FROM TRANSACTIONS;

-- Digital sessions: app and web visits with the page that matters for intent.
CREATE OR REPLACE TABLE DIGITAL_SESSIONS AS
WITH c AS (
  SELECT h.N, h.AGE, h.CHURN_M, h.RISK_NOW, mo.M, mo.MONTH_START, cu.CUSTOMER_ID,
    ic.INTENT_M AS CD_I, im.INTENT_M AS MORT_I, ia.INTENT_M AS AUTO_I
  FROM GEN_HH h JOIN MONTHS mo
  JOIN CUSTOMERS cu ON cu.HOUSEHOLD_ID = 'H' || LPAD(h.N, 5, '0') AND cu.IS_PRIMARY
  LEFT JOIN GEN_INTENT ic ON ic.N = h.N AND ic.PRODUCT = 'CD'
  LEFT JOIN GEN_INTENT im ON im.N = h.N AND im.PRODUCT = 'MORTGAGE'
  LEFT JOIN GEN_INTENT ia ON ia.N = h.N AND ia.PRODUCT = 'AUTO'
  WHERE h.CHURN_M IS NULL OR mo.M < h.CHURN_M),
s AS (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS SLOT FROM TABLE(GENERATOR(ROWCOUNT => 9))),
x AS (
  SELECT c.*, s.SLOT,
    GREATEST(0, FLOOR((IFF(c.AGE < 40, 6, IFF(c.AGE < 60, 4, 2))) * C360_U(c.N * 100 + c.M, 90) * 1.4)
       - IFF((c.CHURN_M IS NOT NULL AND c.M >= c.CHURN_M - 3) OR (c.RISK_NOW = 1 AND c.M >= 10), 2, 0)) AS N_SESS
  FROM c JOIN s)
SELECT 'S' || LPAD(ROW_NUMBER() OVER (ORDER BY N, M, SLOT), 8, '0') AS SESSION_ID, CUSTOMER_ID, 'H' || LPAD(N, 5, '0') AS HOUSEHOLD_ID,
  DATEADD(DAY, FLOOR(C360_U(N * 1000 + M * 10 + SLOT, 91) * 27), MONTH_START) AS SESSION_DATE,
  IFF(C360_U(N * 1000 + M * 10 + SLOT, 92) < 0.7, 'Mobile app', 'Web') AS CHANNEL,
  CASE
    WHEN SLOT >= 7 AND CD_I IS NOT NULL AND M BETWEEN CD_I - 1 AND CD_I THEN 'CD rates'
    WHEN SLOT >= 7 AND MORT_I IS NOT NULL AND M BETWEEN MORT_I - 1 AND MORT_I THEN 'Mortgage rates'
    WHEN SLOT >= 7 AND AUTO_I IS NOT NULL AND M = AUTO_I THEN 'Auto loans'
    WHEN SLOT >= 7 THEN NULL
    ELSE GET(ARRAY_CONSTRUCT('Account summary', 'Account summary', 'Transfers', 'Bill pay', 'Card activity', 'Statements', 'Savings goals', 'CD rates'),
             FLOOR(C360_U(N * 1000 + M * 10 + SLOT, 93) * 8)::INT)::STRING END AS PAGE,
  1 + FLOOR(C360_U(N * 1000 + M * 10 + SLOT, 94) * 12) AS MINUTES
FROM x
WHERE (SLOT <= N_SESS AND SLOT <= 6) OR (SLOT >= 7 AND (
        (CD_I IS NOT NULL AND M BETWEEN CD_I - 1 AND CD_I) OR (MORT_I IS NOT NULL AND M BETWEEN MORT_I - 1 AND MORT_I) OR (AUTO_I IS NOT NULL AND M = AUTO_I)));
DELETE FROM DIGITAL_SESSIONS WHERE PAGE IS NULL;

-- Offer catalog. Eligibility rules are columns so the queue can apply them in SQL.
CREATE OR REPLACE TABLE OFFERS (
  OFFER_ID STRING, OFFER_NAME STRING, PRODUCT STRING, ANNUAL_VALUE NUMBER(10, 0), DEFAULT_CHANNEL STRING,
  MIN_DEPOSITS NUMBER(12, 0), ELIGIBLE_SEGMENTS ARRAY, EXCLUDE_IF_HOLDING STRING, MAX_UNANSWERED_TOUCHES NUMBER, ELIGIBILITY_TEXT STRING);
INSERT INTO OFFERS
SELECT 'O-CD13', '13-month CD special', 'CD', 420, 'Banker call', 10000, ARRAY_CONSTRUCT('Mass affluent', 'Affluent', 'Small business owner', 'Mass market'), 'CD', 3,
  'Deposits of $10,000 or more; no CD today' UNION ALL
SELECT 'O-HYS', 'High-yield savings', 'SAVINGS', 260, 'Email', 2000, ARRAY_CONSTRUCT('Mass market', 'Mass affluent', 'Affluent', 'Small business owner'), 'SAVINGS', 3,
  'Checking balance of $2,000 or more; no savings account today' UNION ALL
SELECT 'O-CARD', 'Premium rewards card', 'CARD', 310, 'Email', 1000, ARRAY_CONSTRUCT('Mass market', 'Mass affluent', 'Affluent', 'Small business owner'), 'CARD', 3,
  'No credit card today; deposits of $1,000 or more' UNION ALL
SELECT 'O-MORT', 'Mortgage pre-approval', 'MORTGAGE', 2400, 'Banker call', 5000, ARRAY_CONSTRUCT('Mass market', 'Mass affluent', 'Affluent', 'Small business owner'), 'MORTGAGE', 3,
  'No mortgage today; deposits of $5,000 or more' UNION ALL
SELECT 'O-AUTO', 'Auto loan pre-approval', 'AUTO', 650, 'App message', 1000, ARRAY_CONSTRUCT('Mass market', 'Mass affluent', 'Affluent', 'Small business owner'), 'AUTO', 3,
  'No auto loan today; deposits of $1,000 or more' UNION ALL
SELECT 'O-RETAIN', 'Relationship review with a banker', 'RETENTION', NULL, 'Banker call', 25000, ARRAY_CONSTRUCT('Mass affluent', 'Affluent', 'Small business owner'), NULL, 3,
  'Deposits of $25,000 or more; value is the household''s annual profit at risk';

-- Campaign touches over the year. Planted: "Mass market · under 35" households without a card get the
-- premium card email six times and never respond (story 3). No campaign targets mortgages (story 4).
CREATE OR REPLACE TABLE CAMPAIGN_TOUCHES AS
WITH camp AS (
  SELECT COLUMN1 AS CAMPAIGN_ID, COLUMN2 AS CAMPAIGN_NAME, COLUMN3 AS OFFER_ID, COLUMN4 AS PRODUCT, COLUMN5 AS CHANNEL, COLUMN6 AS M FROM VALUES
    ('CMP-CARD-EM', 'Premium card · email series', 'O-CARD', 'CARD', 'Email', 3), ('CMP-CARD-EM', 'Premium card · email series', 'O-CARD', 'CARD', 'Email', 4),
    ('CMP-CARD-EM', 'Premium card · email series', 'O-CARD', 'CARD', 'Email', 5), ('CMP-CARD-EM', 'Premium card · email series', 'O-CARD', 'CARD', 'Email', 7),
    ('CMP-CARD-EM', 'Premium card · email series', 'O-CARD', 'CARD', 'Email', 9), ('CMP-CARD-EM', 'Premium card · email series', 'O-CARD', 'CARD', 'Email', 11),
    ('CMP-CD-Q2', 'CD special · spring', 'O-CD13', 'CD', 'App banner', 5), ('CMP-CD-Q3', 'CD special · fall', 'O-CD13', 'CD', 'Email', 9),
    ('CMP-SAV', 'High-yield savings', 'O-HYS', 'SAVINGS', 'Email', 2), ('CMP-SAV', 'High-yield savings', 'O-HYS', 'SAVINGS', 'Email', 8),
    ('CMP-AUTO', 'Auto loan pre-approval', 'O-AUTO', 'AUTO', 'Direct mail', 6)),
hh AS (
  SELECT g.*, h.MARKETING_SEGMENT, ic.ACQ_M AS CARD_ACQ, icd.ACQ_M AS CD_ACQ, isv.ACQ_M AS SAV_ACQ, iau.ACQ_M AS AUTO_ACQ
  FROM GEN_HH g JOIN HOUSEHOLDS h ON h.HOUSEHOLD_ID = 'H' || LPAD(g.N, 5, '0')
  LEFT JOIN GEN_INTENT ic ON ic.N = g.N AND ic.PRODUCT = 'CARD' LEFT JOIN GEN_INTENT icd ON icd.N = g.N AND icd.PRODUCT = 'CD'
  LEFT JOIN GEN_INTENT isv ON isv.N = g.N AND isv.PRODUCT = 'SAVINGS' LEFT JOIN GEN_INTENT iau ON iau.N = g.N AND iau.PRODUCT = 'AUTO'),
t AS (
  SELECT camp.*, hh.N, hh.MARKETING_SEGMENT,
    CASE camp.PRODUCT WHEN 'CARD' THEN hh.CARD_ACQ WHEN 'CD' THEN hh.CD_ACQ WHEN 'SAVINGS' THEN hh.SAV_ACQ ELSE hh.AUTO_ACQ END AS ACQ_M
  FROM camp JOIN hh
  WHERE (hh.CHURN_M IS NULL OR camp.M < hh.CHURN_M) AND CASE camp.CAMPAIGN_ID
    WHEN 'CMP-CARD-EM' THEN hh.H_CARD = 0 AND (hh.MARKETING_SEGMENT = 'Mass market · under 35'
                              OR (hh.MARKETING_SEGMENT = 'Mass affluent · 35 to 54' AND camp.M IN (4, 9)))
    WHEN 'CMP-CD-Q2' THEN hh.H_CD = 0 AND hh.H_SAVINGS = 1 AND hh.SEG_I >= 1 AND C360_U(hh.N, 100) < 0.6
    WHEN 'CMP-CD-Q3' THEN hh.H_CD = 0 AND hh.H_SAVINGS = 1 AND hh.SEG_I >= 1 AND C360_U(hh.N, 101) < 0.6
    WHEN 'CMP-SAV' THEN hh.H_SAVINGS = 0 AND C360_U(hh.N, 102) < 0.7
    ELSE hh.H_AUTO = 0 AND hh.AGE BETWEEN 30 AND 60 AND C360_U(hh.N, 103) < 0.35 END)
SELECT 'K' || LPAD(ROW_NUMBER() OVER (ORDER BY N, M, CAMPAIGN_ID), 7, '0') AS TOUCH_ID, 'H' || LPAD(N, 5, '0') AS HOUSEHOLD_ID,
  CAMPAIGN_ID, CAMPAIGN_NAME, OFFER_ID, CHANNEL, DATEADD(DAY, 4, DATEADD(MONTH, M - 1, '2025-12-01'::DATE)) AS SENT_DATE,
  CASE
    WHEN MARKETING_SEGMENT = 'Mass market · under 35' AND OFFER_ID = 'O-CARD' THEN IFF(C360_U(N * 100 + M, 110) < 0.18, 'Opened', 'No response')
    WHEN ACQ_M IS NOT NULL AND ACQ_M BETWEEN M AND M + 1 THEN 'Accepted'
    WHEN C360_U(N * 100 + M, 112) < 0.10 THEN 'Clicked'
    WHEN C360_U(N * 100 + M, 113) < 0.35 THEN 'Opened'
    ELSE 'No response' END AS RESPONSE
FROM t;

-- Service interactions: short banker and contact-center notes. GENERATOR_INTENT is the template the
-- generator used; it is kept only to measure AI_CLASSIFY agreement and is never shown to the model.
CREATE OR REPLACE TABLE SERVICE_INTERACTIONS AS
WITH tpl AS (
  SELECT COLUMN1 AS INTENT, COLUMN2 AS V, COLUMN3 AS NOTE FROM VALUES
    ('Moving money to another institution', 0, 'Customer asked for the wire cutoff time and how to move a large balance to an account at another firm.'),
    ('Moving money to another institution', 1, 'Called to ask about closing the savings account and transferring the funds out. Said the rate elsewhere is better.'),
    ('Moving money to another institution', 2, 'Asked how long an outgoing ACH transfer to an outside brokerage takes and whether there is a fee.'),
    ('Rate or CD inquiry', 0, 'Asked what our current CD rates are and whether a 13-month term is available.'),
    ('Rate or CD inquiry', 1, 'Wanted to compare savings and CD rates before a CD at another bank matures.'),
    ('Rate or CD inquiry', 2, 'Chat: is there a promotional rate for new money in a certificate of deposit?'),
    ('Home purchase or mortgage question', 0, 'Mentioned they just started a new job and are house hunting; asked how pre-approval works.'),
    ('Home purchase or mortgage question', 1, 'Asked for a letter showing account balances for a home purchase offer.'),
    ('Home purchase or mortgage question', 2, 'Asked whether we can wire the earnest money deposit to a title company this week.'),
    ('Fee complaint', 0, 'Upset about a monthly maintenance fee after the balance dipped below the minimum. Fee refunded once.'),
    ('Fee complaint', 1, 'Complained about an overdraft fee on a card purchase that posted late.'),
    ('Fee complaint', 2, 'Asked why a foreign transaction fee was charged on an online order.'),
    ('Card servicing', 0, 'Reported the debit card lost; card blocked and a replacement ordered.'),
    ('Card servicing', 1, 'Disputed a duplicate card charge at a restaurant; provisional credit issued.'),
    ('Card servicing', 2, 'Asked to raise the daily card spending limit for a trip.'),
    ('Digital banking access', 0, 'Locked out of the mobile app after a phone change; reset sign-in and two-step verification.'),
    ('Digital banking access', 1, 'Could not see the new savings account in online banking; linked it to the profile.'),
    ('Digital banking access', 2, 'Asked how to turn on account alerts in the app.'),
    ('General servicing', 0, 'Updated mailing address after a move within the same city.'),
    ('General servicing', 1, 'Ordered checks and asked about mobile deposit limits.'),
    ('General servicing', 2, 'Visited the branch to deposit cash and asked for a printed statement.')),
picks AS (
  -- Signal notes: leaving and at-risk households ask about moving money; mortgage intent asks about
  -- home purchase; CD intent asks about rates. Everyone else gets 0 to 2 routine notes.
  SELECT h.N, 'Moving money to another institution' AS INTENT, IFF(h.CHURN_M IS NOT NULL, h.CHURN_M - 2, 11) AS M, 1 AS K
  FROM GEN_HH h WHERE (h.CHURN_M IS NOT NULL OR h.RISK_NOW = 1) AND C360_U(h.N, 120) < 0.45 AND h.N NOT IN (417)
  UNION ALL SELECT i.N, 'Home purchase or mortgage question', i.INTENT_M, 2 FROM GEN_INTENT i WHERE i.PRODUCT = 'MORTGAGE' AND C360_U(i.N, 121) < 0.5 AND i.N <> 3150
  UNION ALL SELECT i.N, 'Rate or CD inquiry', i.INTENT_M, 3 FROM GEN_INTENT i WHERE i.PRODUCT = 'CD' AND C360_U(i.N, 122) < 0.5
  UNION ALL SELECT h.N, GET(ARRAY_CONSTRUCT('Fee complaint', 'Card servicing', 'Digital banking access', 'General servicing', 'General servicing'),
                            FLOOR(C360_U(h.N * 10 + r.K, 123) * 5)::INT)::STRING, 1 + FLOOR(C360_U(h.N * 10 + r.K, 124) * 12), 3 + r.K
  FROM GEN_HH h JOIN (SELECT 1 AS K UNION ALL SELECT 2) r WHERE C360_U(h.N * 10 + r.K, 125) < 0.3 AND h.N NOT IN (417, 1208, 3150)
    AND (h.CHURN_M IS NULL OR 1 + FLOOR(C360_U(h.N * 10 + r.K, 124) * 12) < h.CHURN_M))
SELECT 'I' || LPAD(ROW_NUMBER() OVER (ORDER BY p.N, p.M, p.K), 6, '0') AS INTERACTION_ID,
  'C' || LPAD(p.N * 10 + 1, 6, '0') AS CUSTOMER_ID, 'H' || LPAD(p.N, 5, '0') AS HOUSEHOLD_ID,
  DATEADD(DAY, FLOOR(C360_U(p.N * 100 + p.K, 126) * 26), DATEADD(MONTH, p.M - 1, '2025-12-01'::DATE)) AS INTERACTION_DATE,
  GET(ARRAY_CONSTRUCT('Branch', 'Phone', 'Chat'), FLOOR(C360_U(p.N * 100 + p.K, 127) * 3)::INT)::STRING AS CHANNEL,
  t.NOTE::VARCHAR AS NOTE, p.INTENT::VARCHAR AS GENERATOR_INTENT
FROM picks p JOIN tpl t ON t.INTENT = p.INTENT AND t.V = FLOOR(C360_U(p.N * 100 + p.K, 128) * 3)
WHERE p.M BETWEEN 1 AND 12;

-- Planted notes for the four stories. Notes are free text and are not masked, so they never contain names.
INSERT INTO SERVICE_INTERACTIONS
SELECT * FROM VALUES
  ('I900001', 'C004171', 'H00417', '2026-09-24'::DATE, 'Phone', 'Primary customer asked for the wire cutoff time to move about $50,000 to an account at an outside brokerage. Said our savings rate is not competitive and they are consolidating investments there.', 'Moving money to another institution'),
  ('I900002', 'C004172', 'H00417', '2026-11-06'::DATE, 'Branch', 'Joint owner asked whether closing the joint savings account would affect the checking account fee waiver.', 'Moving money to another institution'),
  ('I900003', 'C012082', 'H01208', '2026-06-11'::DATE, 'Branch', 'Customer deposited cash and asked for a printed statement; prefers the branch to the app.', 'General servicing'),
  ('I900004', 'C012082', 'H01208', '2026-08-19'::DATE, 'Branch', 'Customer visited to order checks and asked about mobile deposit limits.', 'General servicing'),
  ('I900005', 'C012082', 'H01208', '2026-10-27'::DATE, 'Phone', 'Customer asked why a monthly maintenance fee was charged on the checking account; fee refunded once.', 'Fee complaint'),
  ('I900006', 'C031501', 'H03150', '2026-11-18'::DATE, 'Chat', 'Customer said they started a new job last month and are house hunting; asked how long mortgage pre-approval takes.', 'Home purchase or mortgage question');

-- --------------------------------------------------------------------------
-- 3. AI_CLASSIFY: intent of every service note (one call per note, 2,713 notes)
-- --------------------------------------------------------------------------
CREATE OR REPLACE TABLE SERVICE_NOTES_AI AS
SELECT INTERACTION_ID, HOUSEHOLD_ID, CUSTOMER_ID, INTERACTION_DATE, CHANNEL, NOTE,
  AI_CLASSIFY(NOTE, ['Moving money to another institution', 'Rate or CD inquiry', 'Home purchase or mortgage question', 'Fee complaint',
                     'Card servicing', 'Digital banking access', 'General servicing'],
              {'task_description': 'Classify the main intent of a bank service note written by a banker or contact-center agent.'}):labels[0]::STRING AS AI_INTENT
FROM SERVICE_INTERACTIONS;

DROP TABLE IF EXISTS GEN_HH;
DROP TABLE IF EXISTS GEN_INTENT;
DROP TABLE IF EXISTS GEN_ACCT;

-- --------------------------------------------------------------------------
-- 4. Dynamic Tables: household-month rollup and customer profitability
-- --------------------------------------------------------------------------
USE SCHEMA CUSTOMER_360_NBA.FEATURES;

-- Monthly profit per account (illustrative): spread on deposits, interest on loans, card interchange,
-- minus $12 a month to serve each account and $8 per branch visit.
CREATE OR REPLACE DYNAMIC TABLE CUSTOMER_PROFIT_MONTHLY
  TARGET_LAG = '1 day' WAREHOUSE = C360_WH
  COMMENT = 'Monthly profit by customer and household (illustrative unit economics)'
AS
WITH acct AS (
  SELECT b.CUSTOMER_ID, b.HOUSEHOLD_ID, b.MONTH_END,
    SUM(b.BALANCE * CASE b.PRODUCT WHEN 'CHECKING' THEN 0.030 WHEN 'SAVINGS' THEN 0.010 WHEN 'CD' THEN 0.005
                                   WHEN 'CARD' THEN 0.120 WHEN 'MORTGAGE' THEN 0.010 ELSE 0.018 END / 12) AS BALANCE_INCOME,
    COUNT(*) AS ACCOUNTS
  FROM CUSTOMER_360_NBA.RAW.BALANCES_MONTHLY b GROUP BY ALL),
card AS (
  SELECT a.CUSTOMER_ID, LAST_DAY(t.TXN_DATE) AS MONTH_END, SUM(-t.AMOUNT) * 0.016 AS INTERCHANGE
  FROM CUSTOMER_360_NBA.RAW.TRANSACTIONS t JOIN CUSTOMER_360_NBA.RAW.ACCOUNTS a ON a.ACCOUNT_ID = t.ACCOUNT_ID
  WHERE a.PRODUCT = 'CARD' AND t.AMOUNT < 0 GROUP BY ALL),
visits AS (
  SELECT CUSTOMER_ID, LAST_DAY(INTERACTION_DATE) AS MONTH_END, COUNT(*) AS BRANCH_VISITS
  FROM CUSTOMER_360_NBA.RAW.SERVICE_INTERACTIONS WHERE CHANNEL = 'Branch' GROUP BY ALL)
SELECT acct.CUSTOMER_ID, acct.HOUSEHOLD_ID, acct.MONTH_END, acct.ACCOUNTS,
  ROUND(acct.BALANCE_INCOME + COALESCE(card.INTERCHANGE, 0) - 12 * acct.ACCOUNTS - 8 * COALESCE(visits.BRANCH_VISITS, 0), 2) AS PROFIT
FROM acct LEFT JOIN card ON card.CUSTOMER_ID = acct.CUSTOMER_ID AND card.MONTH_END = acct.MONTH_END
LEFT JOIN visits ON visits.CUSTOMER_ID = acct.CUSTOMER_ID AND visits.MONTH_END = acct.MONTH_END;

-- One row per household per month: balances, product holdings, categorized spend, digital
-- activity and AI-classified service intents. The Feature Store builds its windows on this.
CREATE OR REPLACE DYNAMIC TABLE HOUSEHOLD_MONTHLY
  TARGET_LAG = '1 day' WAREHOUSE = C360_WH
  COMMENT = 'Household-month rollup of balances, spend, digital and service activity'
AS
WITH bal AS (
  SELECT HOUSEHOLD_ID, MONTH_END,
    SUM(IFF(PRODUCT IN ('CHECKING', 'SAVINGS', 'CD'), BALANCE, 0)) AS DEPOSITS,
    SUM(IFF(PRODUCT IN ('MORTGAGE', 'AUTO'), BALANCE, 0)) AS LOANS,
    SUM(IFF(PRODUCT = 'CARD', BALANCE, 0)) AS CARD_BALANCE,
    COUNT(DISTINCT PRODUCT) AS PRODUCTS,
    MAX(IFF(PRODUCT = 'SAVINGS', 1, 0)) AS HAS_SAVINGS, MAX(IFF(PRODUCT = 'CD', 1, 0)) AS HAS_CD,
    MAX(IFF(PRODUCT = 'CARD', 1, 0)) AS HAS_CARD, MAX(IFF(PRODUCT = 'MORTGAGE', 1, 0)) AS HAS_MORTGAGE,
    MAX(IFF(PRODUCT = 'AUTO', 1, 0)) AS HAS_AUTO,
    SUM(IFF(PRODUCT = 'CHECKING', BALANCE, 0)) AS CHECKING_BALANCE, SUM(IFF(PRODUCT = 'SAVINGS', BALANCE, 0)) AS SAVINGS_BALANCE,
    SUM(IFF(PRODUCT = 'CD', BALANCE, 0)) AS CD_BALANCE, SUM(IFF(PRODUCT = 'MORTGAGE', BALANCE, 0)) AS MORTGAGE_BALANCE,
    SUM(IFF(PRODUCT = 'AUTO', BALANCE, 0)) AS AUTO_BALANCE
  FROM CUSTOMER_360_NBA.RAW.BALANCES_MONTHLY GROUP BY ALL),
txn AS (
  SELECT HOUSEHOLD_ID, LAST_DAY(TXN_DATE) AS MONTH_END,
    SUM(IFF(CATEGORY = 'Payroll deposit', AMOUNT, 0)) AS PAYROLL_IN,
    COUNT(DISTINCT IFF(CATEGORY = 'Payroll deposit', MERCHANT, NULL)) AS PAYROLL_SOURCES,
    MAX(IFF(MERCHANT = 'Payroll ACH · employer 2', 1, 0)) AS NEW_PAYROLL,
    SUM(IFF(CATEGORY = 'Investments · outside brokerage', -AMOUNT, 0)) AS OUTSIDE_BROKERAGE,
    SUM(IFF(CATEGORY = 'Home purchase', -AMOUNT, 0)) AS HOME_PURCHASE_SPEND,
    SUM(IFF(CATEGORY = 'Auto', -AMOUNT, 0)) AS AUTO_SPEND,
    SUM(IFF(CATEGORY = 'Travel', -AMOUNT, 0)) AS TRAVEL_SPEND,
    SUM(IFF(AMOUNT < 0, -AMOUNT, 0)) AS TOTAL_SPEND
  FROM CUSTOMER_360_NBA.RAW.TRANSACTIONS GROUP BY ALL),
dig AS (
  SELECT HOUSEHOLD_ID, LAST_DAY(SESSION_DATE) AS MONTH_END, COUNT(*) AS SESSIONS,
    COUNT_IF(PAGE = 'CD rates') AS CD_RATE_VIEWS, COUNT_IF(PAGE = 'Mortgage rates') AS MORTGAGE_RATE_VIEWS, COUNT_IF(PAGE = 'Auto loans') AS AUTO_LOAN_VIEWS
  FROM CUSTOMER_360_NBA.RAW.DIGITAL_SESSIONS GROUP BY ALL),
svc AS (
  SELECT HOUSEHOLD_ID, LAST_DAY(INTERACTION_DATE) AS MONTH_END,
    COUNT_IF(AI_INTENT = 'Moving money to another institution') AS MOVING_MONEY_NOTES,
    COUNT_IF(AI_INTENT = 'Rate or CD inquiry') AS RATE_NOTES,
    COUNT_IF(AI_INTENT = 'Home purchase or mortgage question') AS HOME_NOTES,
    COUNT_IF(AI_INTENT = 'Fee complaint') AS FEE_NOTES
  FROM CUSTOMER_360_NBA.RAW.SERVICE_NOTES_AI GROUP BY ALL),
prof AS (SELECT HOUSEHOLD_ID, MONTH_END, SUM(PROFIT) AS PROFIT FROM CUSTOMER_PROFIT_MONTHLY GROUP BY ALL)
SELECT bal.*, h.SEGMENT, h.MARKETING_SEGMENT, h.REGION, h.TENURE_YEARS, h.MEMBERS,
  COALESCE(txn.PAYROLL_IN, 0) AS PAYROLL_IN, COALESCE(txn.PAYROLL_SOURCES, 0) AS PAYROLL_SOURCES, COALESCE(txn.NEW_PAYROLL, 0) AS NEW_PAYROLL,
  COALESCE(txn.OUTSIDE_BROKERAGE, 0) AS OUTSIDE_BROKERAGE, COALESCE(txn.HOME_PURCHASE_SPEND, 0) AS HOME_PURCHASE_SPEND,
  COALESCE(txn.AUTO_SPEND, 0) AS AUTO_SPEND, COALESCE(txn.TRAVEL_SPEND, 0) AS TRAVEL_SPEND, COALESCE(txn.TOTAL_SPEND, 0) AS TOTAL_SPEND,
  COALESCE(dig.SESSIONS, 0) AS SESSIONS, COALESCE(dig.CD_RATE_VIEWS, 0) AS CD_RATE_VIEWS,
  COALESCE(dig.MORTGAGE_RATE_VIEWS, 0) AS MORTGAGE_RATE_VIEWS, COALESCE(dig.AUTO_LOAN_VIEWS, 0) AS AUTO_LOAN_VIEWS,
  COALESCE(svc.MOVING_MONEY_NOTES, 0) AS MOVING_MONEY_NOTES, COALESCE(svc.RATE_NOTES, 0) AS RATE_NOTES,
  COALESCE(svc.HOME_NOTES, 0) AS HOME_NOTES, COALESCE(svc.FEE_NOTES, 0) AS FEE_NOTES,
  COALESCE(prof.PROFIT, 0) AS PROFIT
FROM bal JOIN CUSTOMER_360_NBA.RAW.HOUSEHOLDS h ON h.HOUSEHOLD_ID = bal.HOUSEHOLD_ID
LEFT JOIN txn ON txn.HOUSEHOLD_ID = bal.HOUSEHOLD_ID AND txn.MONTH_END = bal.MONTH_END
LEFT JOIN dig ON dig.HOUSEHOLD_ID = bal.HOUSEHOLD_ID AND dig.MONTH_END = bal.MONTH_END
LEFT JOIN svc ON svc.HOUSEHOLD_ID = bal.HOUSEHOLD_ID AND svc.MONTH_END = bal.MONTH_END
LEFT JOIN prof ON prof.HOUSEHOLD_ID = bal.HOUSEHOLD_ID AND prof.MONTH_END = bal.MONTH_END;

-- --------------------------------------------------------------------------
-- 5. Snowflake ML: Feature Store, training, Model Registry
-- --------------------------------------------------------------------------
USE SCHEMA CUSTOMER_360_NBA.ML;

-- Point-in-time labels. Each household is observed at seven month-ends (February to August 2026):
--   CHURNED_3M    deposit accounts closed within the next 3 months
--   NEXT_PRODUCT  first product opened within the next 2 months (0 none, 1 CD, 2 savings, 3 card, 4 auto, 5 mortgage)
CREATE OR REPLACE VIEW TRAINING_SPINE AS
WITH obs AS (
  SELECT DISTINCT HOUSEHOLD_ID, MONTH_END AS OBS_DATE FROM CUSTOMER_360_NBA.FEATURES.HOUSEHOLD_MONTHLY
  WHERE MONTH_END BETWEEN '2026-02-28' AND '2026-08-31' AND DEPOSITS > 0)
SELECT o.HOUSEHOLD_ID, o.OBS_DATE,
  IFF(EXISTS (SELECT 1 FROM CUSTOMER_360_NBA.RAW.ACCOUNTS a WHERE a.HOUSEHOLD_ID = o.HOUSEHOLD_ID AND a.CLOSE_DATE > o.OBS_DATE
              AND a.CLOSE_DATE <= LAST_DAY(DATEADD(MONTH, 3, o.OBS_DATE))), 1, 0) AS CHURNED_3M,
  COALESCE((SELECT MIN_BY(CASE a.PRODUCT WHEN 'CD' THEN 1 WHEN 'SAVINGS' THEN 2 WHEN 'CARD' THEN 3 WHEN 'AUTO' THEN 4 WHEN 'MORTGAGE' THEN 5 END, a.OPEN_DATE)
            FROM CUSTOMER_360_NBA.RAW.ACCOUNTS a WHERE a.HOUSEHOLD_ID = o.HOUSEHOLD_ID AND a.PRODUCT <> 'CHECKING'
              AND a.OPEN_DATE > o.OBS_DATE AND a.OPEN_DATE <= LAST_DAY(DATEADD(MONTH, 2, o.OBS_DATE))), 0) AS NEXT_PRODUCT
FROM obs o;

CREATE TABLE IF NOT EXISTS MODEL_EVAL (MODEL_NAME STRING, VERSION_NAME STRING, PAYLOAD VARIANT, CREATED_AT TIMESTAMP_NTZ);

CREATE OR REPLACE PROCEDURE TRAIN_MODELS()
RETURNS VARIANT
LANGUAGE PYTHON
RUNTIME_VERSION = '3.11'
PACKAGES = ('snowflake-snowpark-python', 'snowflake-ml-python', 'xgboost', 'scikit-learn', 'pandas', 'numpy')
HANDLER = 'run'
COMMENT = 'Registers the HOUSEHOLD_SIGNALS feature view, trains the churn and propensity models, and logs them to the Model Registry'
AS
$$
import json, numpy as np, pandas as pd, xgboost as xgb
from sklearn.metrics import roc_auc_score
from snowflake.ml.feature_store import FeatureStore, Entity, FeatureView, CreationMode
from snowflake.ml.registry import Registry
from snowflake.ml.model import task

DB, WH = 'CUSTOMER_360_NBA', 'C360_WH'
FEATURES = ['DEPOSITS', 'LOANS', 'CARD_BALANCE', 'PRODUCTS', 'HAS_SAVINGS', 'HAS_CD', 'HAS_CARD', 'HAS_MORTGAGE', 'HAS_AUTO',
            'TENURE_YEARS', 'MEMBERS', 'SEGMENT_CODE', 'DEPOSIT_CHANGE_3M', 'DEPOSIT_DECLINES_3M', 'OUTSIDE_BROKERAGE_3M',
            'HOME_PURCHASE_3M', 'NEW_PAYROLL_3M', 'AUTO_SPEND_2M', 'TRAVEL_SPEND_2M', 'CD_RATE_VIEWS_2M', 'MORTGAGE_RATE_VIEWS_2M',
            'AUTO_LOAN_VIEWS_2M', 'SESSIONS_3M', 'MOVING_MONEY_NOTES_3M', 'RATE_NOTES_3M', 'HOME_NOTES_3M', 'FEE_NOTES_6M', 'PROFIT_3M']
CLASSES = ['NONE', 'CD', 'SAVINGS', 'CARD', 'AUTO', 'MORTGAGE']

SIGNALS_SQL = """
SELECT HOUSEHOLD_ID, MONTH_END,
  DEPOSITS::FLOAT AS DEPOSITS, LOANS::FLOAT AS LOANS, CARD_BALANCE::FLOAT AS CARD_BALANCE, PRODUCTS::FLOAT AS PRODUCTS,
  HAS_SAVINGS::FLOAT AS HAS_SAVINGS, HAS_CD::FLOAT AS HAS_CD, HAS_CARD::FLOAT AS HAS_CARD, HAS_MORTGAGE::FLOAT AS HAS_MORTGAGE,
  HAS_AUTO::FLOAT AS HAS_AUTO, TENURE_YEARS::FLOAT AS TENURE_YEARS, MEMBERS::FLOAT AS MEMBERS,
  DECODE(SEGMENT, 'Mass market', 0, 'Mass affluent', 1, 'Affluent', 2, 3)::FLOAT AS SEGMENT_CODE,
  COALESCE(DEPOSITS / NULLIF(LAG(DEPOSITS, 3) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END), 0) - 1, 0)::FLOAT AS DEPOSIT_CHANGE_3M,
  SUM(DEPOSIT_DECLINE) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS DEPOSIT_DECLINES_3M,
  SUM(OUTSIDE_BROKERAGE) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS OUTSIDE_BROKERAGE_3M,
  SUM(HOME_PURCHASE_SPEND) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS HOME_PURCHASE_3M,
  MAX(NEW_PAYROLL) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS NEW_PAYROLL_3M,
  SUM(AUTO_SPEND) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)::FLOAT AS AUTO_SPEND_2M,
  SUM(TRAVEL_SPEND) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)::FLOAT AS TRAVEL_SPEND_2M,
  SUM(CD_RATE_VIEWS) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)::FLOAT AS CD_RATE_VIEWS_2M,
  SUM(MORTGAGE_RATE_VIEWS) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)::FLOAT AS MORTGAGE_RATE_VIEWS_2M,
  SUM(AUTO_LOAN_VIEWS) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)::FLOAT AS AUTO_LOAN_VIEWS_2M,
  SUM(SESSIONS) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS SESSIONS_3M,
  SUM(MOVING_MONEY_NOTES) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS MOVING_MONEY_NOTES_3M,
  SUM(RATE_NOTES) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS RATE_NOTES_3M,
  SUM(HOME_NOTES) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS HOME_NOTES_3M,
  SUM(FEE_NOTES) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 5 PRECEDING AND CURRENT ROW)::FLOAT AS FEE_NOTES_6M,
  SUM(PROFIT) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)::FLOAT AS PROFIT_3M
FROM (SELECT *, IFF(DEPOSITS < 0.95 * LAG(DEPOSITS) OVER (PARTITION BY HOUSEHOLD_ID ORDER BY MONTH_END), 1, 0) AS DEPOSIT_DECLINE
      FROM CUSTOMER_360_NBA.FEATURES.HOUSEHOLD_MONTHLY)"""

def lift_top_decile(y, p):
    n = max(1, len(p) // 10)
    top = np.argsort(-p)[:n]
    base = y.mean()
    return round(float(y[top].mean() / base), 2) if base > 0 else None

def run(session):
    fs = FeatureStore(session=session, database=DB, name='FEATURES', default_warehouse=WH,
                      creation_mode=CreationMode.CREATE_IF_NOT_EXIST)
    hh = Entity(name='HOUSEHOLD', join_keys=['HOUSEHOLD_ID'], desc='A banking household (one or more customers)')
    fs.register_entity(hh)
    fv = fs.register_feature_view(
        FeatureView(name='HOUSEHOLD_SIGNALS', entities=[hh], feature_df=session.sql(SIGNALS_SQL), timestamp_col='MONTH_END',
                    refresh_freq='1 day', desc='Monthly household balances, holdings, spend signals, digital intent and AI-classified service intents'),
        version='1', block=True, overwrite=True)

    spine = session.table(f'{DB}.ML.TRAINING_SPINE')
    ts = fs.generate_training_set(spine_df=spine, features=[fv], spine_timestamp_col='OBS_DATE',
                                  spine_label_cols=['CHURNED_3M', 'NEXT_PRODUCT']).to_pandas()
    ts['OBS_DATE'] = pd.to_datetime(ts['OBS_DATE'])
    ts = ts.sort_values(['HOUSEHOLD_ID', 'OBS_DATE']).reset_index(drop=True)  # fixed row order -> same model every run
    ts[FEATURES] = ts[FEATURES].astype('float64').fillna(0.0)
    train = ts[ts.OBS_DATE <= '2026-06-30']
    test = ts[ts.OBS_DATE > '2026-06-30']

    reg = Registry(session=session, database_name=DB, schema_name='ML')
    for name in ['CHURN_MODEL', 'PROPENSITY_MODEL']:
        try:
            reg.delete_model(name)
        except Exception:
            pass
    session.sql(f'TRUNCATE TABLE {DB}.ML.MODEL_EVAL').collect()
    out = {}

    # Churn: binary XGBoost, logged with explainability (Preview) for SHAP drivers.
    churn = xgb.XGBClassifier(max_depth=4, learning_rate=0.08, n_estimators=250, subsample=0.8, colsample_bytree=0.8,
                              min_child_weight=5, random_state=7, n_jobs=1, eval_metric='auc')
    churn.fit(train[FEATURES], train.CHURNED_3M)
    p = churn.predict_proba(test[FEATURES])[:, 1]
    imp = churn.get_booster().get_score(importance_type='gain'); tot = sum(imp.values())
    churn_eval = {'auc': round(float(roc_auc_score(test.CHURNED_3M, p)), 4), 'liftTopDecile': lift_top_decile(test.CHURNED_3M.values, p),
                  'trainRows': int(len(train)), 'testRows': int(len(test)), 'positiveRate': round(float(test.CHURNED_3M.mean()), 4),
                  'importance': sorted([{'feature': k, 'importance': round(v / tot, 4)} for k, v in imp.items()], key=lambda r: -r['importance'])[:10],
                  'features': FEATURES, 'trainWindow': 'Observed Feb to Jun 2026', 'testWindow': 'Observed Jul to Aug 2026'}
    reg.log_model(churn, model_name='CHURN_MODEL', version_name='V1', sample_input_data=train[FEATURES].head(500),
                  task=task.Task.TABULAR_BINARY_CLASSIFICATION, conda_dependencies=['xgboost'], target_platforms=['WAREHOUSE'],
                  options={'enable_explainability': True}, comment='Household attrition within 3 months (XGBoost, synthetic data)',
                  metrics={'test_auc': churn_eval['auc'], 'lift_top_decile': churn_eval['liftTopDecile']})
    session.sql(f"INSERT INTO {DB}.ML.MODEL_EVAL SELECT 'CHURN_MODEL', 'V1', PARSE_JSON(?), SYSDATE()", params=[json.dumps(churn_eval)]).collect()
    out['churn'] = {k: churn_eval[k] for k in ['auc', 'liftTopDecile']}

    # Propensity: multi-class XGBoost over the next product opened (NONE, CD, SAVINGS, CARD, AUTO, MORTGAGE).
    prop = xgb.XGBClassifier(objective='multi:softprob', num_class=6, max_depth=4, learning_rate=0.08, n_estimators=250,
                             subsample=0.8, colsample_bytree=0.8, min_child_weight=3, random_state=7, n_jobs=1, eval_metric='mlogloss')
    prop.fit(train[FEATURES], train.NEXT_PRODUCT)
    pp = prop.predict_proba(test[FEATURES])
    per_class = []
    for i, c in enumerate(CLASSES[1:], start=1):
        y = (test.NEXT_PRODUCT.values == i).astype(int)
        per_class.append({'product': c, 'positives': int(y.sum()),
                          'auc': round(float(roc_auc_score(y, pp[:, i])), 4) if 0 < y.sum() < len(y) else None,
                          'liftTopDecile': lift_top_decile(y, pp[:, i])})
    imp = prop.get_booster().get_score(importance_type='gain'); tot = sum(imp.values())
    prop_eval = {'classes': CLASSES, 'perProduct': per_class, 'trainRows': int(len(train)), 'testRows': int(len(test)),
                 'importance': sorted([{'feature': k, 'importance': round(v / tot, 4)} for k, v in imp.items()], key=lambda r: -r['importance'])[:10],
                 'features': FEATURES, 'horizon': 'Next 2 months'}
    reg.log_model(prop, model_name='PROPENSITY_MODEL', version_name='V1', sample_input_data=train[FEATURES].head(500),
                  task=task.Task.TABULAR_MULTI_CLASSIFICATION, conda_dependencies=['xgboost'], target_platforms=['WAREHOUSE'],
                  options={'enable_explainability': False}, comment='Next product within 2 months (multi-class XGBoost, synthetic data)')
    session.sql(f"INSERT INTO {DB}.ML.MODEL_EVAL SELECT 'PROPENSITY_MODEL', 'V1', PARSE_JSON(?), SYSDATE()", params=[json.dumps(prop_eval)]).collect()
    out['propensity'] = per_class
    return out
$$;

CALL TRAIN_MODELS();

-- --------------------------------------------------------------------------
-- 6. Batch scoring with the registered models, and SHAP churn drivers from
--    explain (Preview). Scores every active household at 2026-11-30.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS HOUSEHOLD_SCORES (HOUSEHOLD_ID STRING, CHURN_SCORE FLOAT, P_CD FLOAT, P_SAVINGS FLOAT, P_CARD FLOAT,
  P_AUTO FLOAT, P_MORTGAGE FLOAT, CHURN_DRIVERS VARIANT, MODEL_VERSIONS STRING, SCORED_AT TIMESTAMP_NTZ);

CREATE OR REPLACE PROCEDURE SCORE_HOUSEHOLDS()
RETURNS VARIANT
LANGUAGE PYTHON
RUNTIME_VERSION = '3.11'
PACKAGES = ('snowflake-snowpark-python', 'snowflake-ml-python', 'pandas', 'numpy')
HANDLER = 'run'
COMMENT = 'Scores active households with CHURN_MODEL and PROPENSITY_MODEL and stores the top three SHAP churn drivers'
AS
$$
import json, pandas as pd
from snowflake.ml.registry import Registry

DB = 'CUSTOMER_360_NBA'

def run(session):
    feats = session.sql(f"""
        SELECT * FROM {DB}.FEATURES."HOUSEHOLD_SIGNALS$1" WHERE MONTH_END = '2026-11-30' AND DEPOSITS > 0
        ORDER BY HOUSEHOLD_ID""").to_pandas()
    reg = Registry(session=session, database_name=DB, schema_name='ML')
    churn = reg.get_model('CHURN_MODEL').version('V1')
    prop = reg.get_model('PROPENSITY_MODEL').version('V1')
    cols = [f.name for f in churn.show_functions()[0]['signature'].inputs]
    x = feats[cols].astype('float64').fillna(0.0).reset_index(drop=True)
    pc = churn.run(x, function_name='predict_proba')
    pp = prop.run(x, function_name='predict_proba')
    shap = churn.run(x, function_name='explain')
    drivers = []
    for i in range(len(x)):
        contrib = sorted([(c, float(x.iloc[i][c]), float(shap.iloc[i][f'{c}_explanation'])) for c in cols], key=lambda r: -r[2])[:3]
        drivers.append(json.dumps([{'feature': f, 'value': round(v, 4), 'contribution': round(s, 4)} for f, v, s in contrib if s > 0]))
    out = pd.DataFrame({'HOUSEHOLD_ID': feats.HOUSEHOLD_ID.values, 'CHURN_SCORE': pc['output_feature_1'].values,
                        'P_CD': pp['output_feature_1'].values, 'P_SAVINGS': pp['output_feature_2'].values, 'P_CARD': pp['output_feature_3'].values,
                        'P_AUTO': pp['output_feature_4'].values, 'P_MORTGAGE': pp['output_feature_5'].values, 'CHURN_DRIVERS': drivers})
    session.write_pandas(out, 'SCORES_STAGE', database=DB, schema='ML', auto_create_table=True, overwrite=True)
    session.sql(f'TRUNCATE TABLE {DB}.ML.HOUSEHOLD_SCORES').collect()
    session.sql(f"""INSERT INTO {DB}.ML.HOUSEHOLD_SCORES
        SELECT HOUSEHOLD_ID, ROUND(CHURN_SCORE, 4), ROUND(P_CD, 4), ROUND(P_SAVINGS, 4), ROUND(P_CARD, 4), ROUND(P_AUTO, 4), ROUND(P_MORTGAGE, 4),
               PARSE_JSON(CHURN_DRIVERS), 'CHURN_MODEL V1, PROPENSITY_MODEL V1', SYSDATE()
        FROM {DB}.ML.SCORES_STAGE""").collect()
    session.sql(f'DROP TABLE IF EXISTS {DB}.ML.SCORES_STAGE').collect()
    return {'scored': int(len(out))}
$$;

CALL SCORE_HOUSEHOLDS();

-- --------------------------------------------------------------------------
-- 7. App layer: household 360 view, offer eligibility, next best action queue
-- --------------------------------------------------------------------------
USE SCHEMA CUSTOMER_360_NBA.APP;

CREATE TABLE IF NOT EXISTS NBA_ACTIONS (HOUSEHOLD_ID STRING, OFFER_ID STRING, ACTION STRING, ASSIGNEE STRING, NOTE STRING,
  ACTED_BY STRING, ACTED_AT TIMESTAMP_NTZ DEFAULT SYSDATE());

-- Current state of every household (as of 2026-11-30), with 12-month profit and its decile.
CREATE OR REPLACE VIEW V_HOUSEHOLD_CURRENT AS
WITH prof AS (
  SELECT HOUSEHOLD_ID, SUM(PROFIT) AS PROFIT_12M FROM CUSTOMER_360_NBA.FEATURES.CUSTOMER_PROFIT_MONTHLY GROUP BY ALL),
cur AS (SELECT * FROM CUSTOMER_360_NBA.FEATURES."HOUSEHOLD_SIGNALS$1" WHERE MONTH_END = '2026-11-30'),
left_hh AS (
  SELECT HOUSEHOLD_ID, MAX(CLOSE_DATE) AS CLOSED_ON FROM CUSTOMER_360_NBA.RAW.ACCOUNTS WHERE CLOSE_DATE IS NOT NULL GROUP BY ALL)
SELECT h.HOUSEHOLD_ID, 'The ' || h.FAMILY_NAME || ' household' AS HOUSEHOLD_NAME, h.FAMILY_NAME, h.SEGMENT, h.MARKETING_SEGMENT, h.REGION,
  h.TENURE_YEARS, h.MEMBERS,
  IFF(l.CLOSED_ON IS NOT NULL, 'Attrited', 'Active') AS STATUS, l.CLOSED_ON,
  COALESCE(cur.DEPOSITS, 0) AS DEPOSITS, COALESCE(cur.LOANS, 0) AS LOANS, COALESCE(cur.CARD_BALANCE, 0) AS CARD_BALANCE,
  COALESCE(cur.PRODUCTS, 0) AS PRODUCTS, cur.HAS_SAVINGS, cur.HAS_CD, cur.HAS_CARD, cur.HAS_MORTGAGE, cur.HAS_AUTO,
  ROUND(cur.DEPOSIT_CHANGE_3M, 4) AS DEPOSIT_CHANGE_3M, cur.DEPOSIT_DECLINES_3M,
  COALESCE(cur.DEPOSIT_DECLINES_3M, 0) = 3 AS BALANCES_FALLING,
  cur.OUTSIDE_BROKERAGE_3M, cur.HOME_PURCHASE_3M, cur.NEW_PAYROLL_3M, cur.CD_RATE_VIEWS_2M, cur.MORTGAGE_RATE_VIEWS_2M,
  cur.MOVING_MONEY_NOTES_3M, cur.SESSIONS_3M,
  ROUND(p.PROFIT_12M, 0) AS PROFIT_12M, NTILE(10) OVER (ORDER BY p.PROFIT_12M) AS PROFIT_DECILE,
  s.CHURN_SCORE, s.P_CD, s.P_SAVINGS, s.P_CARD, s.P_AUTO, s.P_MORTGAGE, s.CHURN_DRIVERS
FROM CUSTOMER_360_NBA.RAW.HOUSEHOLDS h
LEFT JOIN cur ON cur.HOUSEHOLD_ID = h.HOUSEHOLD_ID
LEFT JOIN prof p ON p.HOUSEHOLD_ID = h.HOUSEHOLD_ID
LEFT JOIN left_hh l ON l.HOUSEHOLD_ID = h.HOUSEHOLD_ID
LEFT JOIN CUSTOMER_360_NBA.ML.HOUSEHOLD_SCORES s ON s.HOUSEHOLD_ID = h.HOUSEHOLD_ID;

-- Every household-offer pair with each eligibility rule evaluated, the expected value and a reason.
-- Expected value = 2-month propensity x the offer's annual value. For the retention review it is
-- churn score x 35% save rate x the household's 12-month profit.
CREATE OR REPLACE VIEW V_OFFER_CANDIDATES AS
WITH unanswered AS (
  SELECT HOUSEHOLD_ID, OFFER_ID, COUNT(*) AS TOUCHES_6M, COUNT_IF(RESPONSE IN ('Clicked', 'Accepted')) AS RESPONSES_6M
  FROM CUSTOMER_360_NBA.RAW.CAMPAIGN_TOUCHES WHERE SENT_DATE > '2026-05-31' GROUP BY ALL),
pairs AS (
  SELECT h.*, o.OFFER_ID, o.OFFER_NAME, o.PRODUCT, o.ANNUAL_VALUE, o.DEFAULT_CHANNEL, o.MIN_DEPOSITS, o.MAX_UNANSWERED_TOUCHES,
    COALESCE(u.TOUCHES_6M, 0) AS TOUCHES_6M, COALESCE(u.RESPONSES_6M, 0) AS RESPONSES_6M,
    ARRAY_CONTAINS(h.SEGMENT::VARIANT, o.ELIGIBLE_SEGMENTS) AS SEGMENT_OK,
    h.DEPOSITS >= o.MIN_DEPOSITS AS DEPOSITS_OK,
    CASE o.EXCLUDE_IF_HOLDING WHEN 'CD' THEN h.HAS_CD WHEN 'SAVINGS' THEN h.HAS_SAVINGS WHEN 'CARD' THEN h.HAS_CARD
      WHEN 'MORTGAGE' THEN h.HAS_MORTGAGE WHEN 'AUTO' THEN h.HAS_AUTO ELSE 0 END = 0 AS NOT_HELD,
    NOT (COALESCE(u.TOUCHES_6M, 0) - COALESCE(u.RESPONSES_6M, 0) >= o.MAX_UNANSWERED_TOUCHES AND COALESCE(u.RESPONSES_6M, 0) = 0) AS NOT_FATIGUED,
    CASE o.PRODUCT WHEN 'CD' THEN h.P_CD WHEN 'SAVINGS' THEN h.P_SAVINGS WHEN 'CARD' THEN h.P_CARD WHEN 'AUTO' THEN h.P_AUTO
      WHEN 'MORTGAGE' THEN h.P_MORTGAGE ELSE h.CHURN_SCORE * 0.35 END AS PROPENSITY
  FROM V_HOUSEHOLD_CURRENT h CROSS JOIN CUSTOMER_360_NBA.RAW.OFFERS o
  LEFT JOIN unanswered u ON u.HOUSEHOLD_ID = h.HOUSEHOLD_ID AND u.OFFER_ID = o.OFFER_ID
  WHERE h.STATUS = 'Active' AND h.CHURN_SCORE IS NOT NULL)
SELECT HOUSEHOLD_ID, HOUSEHOLD_NAME, SEGMENT, MARKETING_SEGMENT, DEPOSITS, CHURN_SCORE, PROFIT_12M, PROFIT_DECILE,
  OFFER_ID, OFFER_NAME, PRODUCT, DEFAULT_CHANNEL AS CHANNEL, TOUCHES_6M, RESPONSES_6M,
  SEGMENT_OK, DEPOSITS_OK, NOT_HELD, NOT_FATIGUED, SEGMENT_OK AND DEPOSITS_OK AND NOT_HELD AND NOT_FATIGUED AS ELIGIBLE,
  ROUND(PROPENSITY, 4) AS PROPENSITY,
  ROUND(PROPENSITY * IFF(PRODUCT = 'RETENTION', GREATEST(PROFIT_12M, 0), ANNUAL_VALUE), 2) AS EXPECTED_VALUE,
  CASE PRODUCT
    WHEN 'RETENTION' THEN 'Deposits ' || IFF(DEPOSIT_CHANGE_3M < 0, 'down ' || TO_VARCHAR(ROUND(-100 * DEPOSIT_CHANGE_3M)) || '%', 'flat') || ' in 3 months'
      || IFF(OUTSIDE_BROKERAGE_3M > 0, '; $' || TRIM(TO_VARCHAR(ROUND(OUTSIDE_BROKERAGE_3M), '999,999')) || ' card spend at an outside brokerage', '')
      || IFF(MOVING_MONEY_NOTES_3M > 0, '; asked about moving money', '')
    WHEN 'MORTGAGE' THEN IFF(NEW_PAYROLL_3M > 0 OR HOME_PURCHASE_3M > 0, 'Life event: '
      || IFF(NEW_PAYROLL_3M > 0, 'new payroll deposit', '') || IFF(NEW_PAYROLL_3M > 0 AND HOME_PURCHASE_3M > 0, ' and ', '')
      || IFF(HOME_PURCHASE_3M > 0, '$' || TRIM(TO_VARCHAR(ROUND(HOME_PURCHASE_3M), '999,999')) || ' home-purchase spend', ''), 'Model propensity')
    WHEN 'CD' THEN IFF(CD_RATE_VIEWS_2M > 0, 'Viewed CD rates ' || CD_RATE_VIEWS_2M::INT || ' times; ', '') || '$' || TRIM(TO_VARCHAR(ROUND(DEPOSITS), '9,999,999')) || ' in deposits'
    ELSE 'Model propensity' END AS REASON
FROM pairs;

-- Best eligible offer per household, ranked by expected value. Suppressed households drop out.
CREATE OR REPLACE VIEW V_NBA_QUEUE AS
WITH latest AS (
  SELECT HOUSEHOLD_ID, ACTION, ASSIGNEE, ACTED_AT FROM NBA_ACTIONS
  QUALIFY ROW_NUMBER() OVER (PARTITION BY HOUSEHOLD_ID ORDER BY ACTED_AT DESC) = 1),
best AS (
  SELECT c.*, l.ACTION AS LAST_ACTION, l.ASSIGNEE, l.ACTED_AT
  FROM V_OFFER_CANDIDATES c LEFT JOIN latest l ON l.HOUSEHOLD_ID = c.HOUSEHOLD_ID
  WHERE c.ELIGIBLE AND COALESCE(l.ACTION, '') <> 'Suppressed'
  QUALIFY ROW_NUMBER() OVER (PARTITION BY c.HOUSEHOLD_ID ORDER BY c.EXPECTED_VALUE DESC, c.OFFER_ID) = 1)
SELECT best.*, ROW_NUMBER() OVER (ORDER BY EXPECTED_VALUE DESC, HOUSEHOLD_ID) AS QUEUE_RANK FROM best;

-- Latest feature row per household, so the app roles can re-score one household live without
-- access to the FEATURES schema.
CREATE OR REPLACE VIEW V_LATEST_SIGNALS AS
SELECT * FROM CUSTOMER_360_NBA.FEATURES."HOUSEHOLD_SIGNALS$1" WHERE MONTH_END = '2026-11-30';

-- Campaign touches with the household's segment, for response and fatigue analysis.
CREATE OR REPLACE VIEW V_CAMPAIGN_TOUCHES AS
SELECT t.TOUCH_ID, t.HOUSEHOLD_ID, t.CAMPAIGN_ID, t.CAMPAIGN_NAME, t.OFFER_ID, o.OFFER_NAME, o.PRODUCT, t.CHANNEL, t.SENT_DATE,
  t.RESPONSE, IFF(t.RESPONSE IN ('Clicked', 'Accepted'), 1, 0) AS RESPONDED, IFF(t.RESPONSE = 'Accepted', 1, 0) AS ACCEPTED,
  h.SEGMENT, h.MARKETING_SEGMENT
FROM CUSTOMER_360_NBA.RAW.CAMPAIGN_TOUCHES t
JOIN CUSTOMER_360_NBA.RAW.OFFERS o ON o.OFFER_ID = t.OFFER_ID
JOIN CUSTOMER_360_NBA.RAW.HOUSEHOLDS h ON h.HOUSEHOLD_ID = t.HOUSEHOLD_ID;

-- Each household's monthly balance by product, and the portfolio trend, both read from the
-- HOUSEHOLD_MONTHLY Dynamic Table (products a household doesn't hold that month are left out).
CREATE OR REPLACE VIEW V_BALANCE_HISTORY AS
SELECT * FROM (
  SELECT m.HOUSEHOLD_ID, m.MONTH_END, p.VALUE[0]::STRING AS PRODUCT, p.VALUE[1]::FLOAT AS BALANCE
  FROM CUSTOMER_360_NBA.FEATURES.HOUSEHOLD_MONTHLY m,
    LATERAL FLATTEN(ARRAY_CONSTRUCT(ARRAY_CONSTRUCT('CHECKING', m.CHECKING_BALANCE), ARRAY_CONSTRUCT('SAVINGS', m.SAVINGS_BALANCE),
      ARRAY_CONSTRUCT('CD', m.CD_BALANCE), ARRAY_CONSTRUCT('MORTGAGE', m.MORTGAGE_BALANCE), ARRAY_CONSTRUCT('AUTO', m.AUTO_BALANCE),
      ARRAY_CONSTRUCT('CARD', m.CARD_BALANCE))) p)
WHERE BALANCE <> 0;

CREATE OR REPLACE VIEW V_BALANCE_TREND AS
SELECT MONTH_END, PRODUCT, ROUND(SUM(BALANCE), 0) AS BALANCE, COUNT(DISTINCT HOUSEHOLD_ID) AS HOUSEHOLDS
FROM V_BALANCE_HISTORY GROUP BY ALL;

-- Service notes with their stored AI_CLASSIFY intent; the app re-classifies a household's latest notes live.
CREATE OR REPLACE VIEW V_SERVICE_NOTES AS
SELECT INTERACTION_ID, HOUSEHOLD_ID, INTERACTION_DATE, CHANNEL, NOTE, AI_INTENT FROM CUSTOMER_360_NBA.RAW.SERVICE_NOTES_AI;

-- Accounts with the latest balance, and each household's monthly balance by product.
CREATE OR REPLACE VIEW V_ACCOUNTS AS
SELECT a.ACCOUNT_ID, a.CUSTOMER_ID, a.HOUSEHOLD_ID, a.PRODUCT, a.OPEN_DATE, a.CLOSE_DATE, a.RATE,
  (SELECT MAX_BY(b.BALANCE, b.MONTH_END) FROM CUSTOMER_360_NBA.RAW.BALANCES_MONTHLY b WHERE b.ACCOUNT_ID = a.ACCOUNT_ID) AS BALANCE
FROM CUSTOMER_360_NBA.RAW.ACCOUNTS a;


-- Recent events per household: signal transactions, AI-classified service notes, campaign touches,
-- and account openings and closings.
CREATE OR REPLACE VIEW V_EVENTS AS
SELECT HOUSEHOLD_ID, TXN_DATE AS EVENT_DATE, 'Transaction' AS KIND, CATEGORY AS TITLE, MERCHANT AS DETAIL, AMOUNT
FROM CUSTOMER_360_NBA.RAW.TRANSACTIONS
WHERE CATEGORY IN ('Investments · outside brokerage', 'Home purchase', 'Auto', 'Travel') OR MERCHANT = 'Payroll ACH · employer 2'
UNION ALL
SELECT HOUSEHOLD_ID, INTERACTION_DATE, 'Service note', AI_INTENT, CHANNEL || ': ' || NOTE, NULL FROM CUSTOMER_360_NBA.RAW.SERVICE_NOTES_AI
UNION ALL
SELECT HOUSEHOLD_ID, SENT_DATE, 'Campaign', CAMPAIGN_NAME, CHANNEL || ' · ' || RESPONSE, NULL FROM CUSTOMER_360_NBA.RAW.CAMPAIGN_TOUCHES
UNION ALL
SELECT HOUSEHOLD_ID, OPEN_DATE, 'Account opened', INITCAP(PRODUCT), ACCOUNT_ID, NULL FROM CUSTOMER_360_NBA.RAW.ACCOUNTS WHERE OPEN_DATE >= '2025-12-01'
UNION ALL
SELECT HOUSEHOLD_ID, CLOSE_DATE, 'Account closed', INITCAP(PRODUCT), ACCOUNT_ID, NULL FROM CUSTOMER_360_NBA.RAW.ACCOUNTS WHERE CLOSE_DATE IS NOT NULL;

-- Customers with PII. Masking policies (section 8) decide what each role sees.
CREATE OR REPLACE VIEW V_CUSTOMERS AS
SELECT c.CUSTOMER_ID, c.HOUSEHOLD_ID, c.IS_PRIMARY, c.FIRST_NAME, c.LAST_NAME, c.AGE, c.DATE_OF_BIRTH, c.EMAIL, c.PHONE,
  ROUND(SUM(p.PROFIT), 0) AS PROFIT_12M
FROM CUSTOMER_360_NBA.RAW.CUSTOMERS c
LEFT JOIN CUSTOMER_360_NBA.FEATURES.CUSTOMER_PROFIT_MONTHLY p ON p.CUSTOMER_ID = c.CUSTOMER_ID
GROUP BY ALL;

-- --------------------------------------------------------------------------
-- 8. Dynamic Data Masking: marketing analysts see no direct identifiers
-- --------------------------------------------------------------------------
USE SCHEMA CUSTOMER_360_NBA.RAW;
CREATE OR REPLACE MASKING POLICY PII_TEXT_MASK AS (val STRING) RETURNS STRING ->
  CASE WHEN IS_ROLE_IN_SESSION('C360_BANKER_ROLE') THEN val ELSE '••••••' END
  COMMENT = 'Email and phone: visible to relationship bankers only';
CREATE OR REPLACE MASKING POLICY FIRST_NAME_MASK AS (val STRING) RETURNS STRING ->
  CASE WHEN IS_ROLE_IN_SESSION('C360_BANKER_ROLE') THEN val ELSE LEFT(val, 1) || '.' END
  COMMENT = 'First name: initial only outside the banker role';
CREATE OR REPLACE MASKING POLICY DOB_MASK AS (val DATE) RETURNS DATE ->
  CASE WHEN IS_ROLE_IN_SESSION('C360_BANKER_ROLE') THEN val ELSE DATE_TRUNC(YEAR, val) END
  COMMENT = 'Date of birth: year only outside the banker role';
ALTER TABLE CUSTOMERS MODIFY COLUMN EMAIL SET MASKING POLICY PII_TEXT_MASK;
ALTER TABLE CUSTOMERS MODIFY COLUMN PHONE SET MASKING POLICY PII_TEXT_MASK;
ALTER TABLE CUSTOMERS MODIFY COLUMN FIRST_NAME SET MASKING POLICY FIRST_NAME_MASK;
ALTER TABLE CUSTOMERS MODIFY COLUMN DATE_OF_BIRTH SET MASKING POLICY DOB_MASK;

-- --------------------------------------------------------------------------
-- 9. Semantic view and Cortex Agent for campaign questions
-- --------------------------------------------------------------------------
USE SCHEMA CUSTOMER_360_NBA.APP;
CREATE OR REPLACE SEMANTIC VIEW C360_SV
  TABLES (
    HOUSEHOLDS AS V_HOUSEHOLD_CURRENT PRIMARY KEY (HOUSEHOLD_ID)
      COMMENT = 'One row per household as of 2026-11-30 with balances, holdings, signals, churn score and product propensities',
    TOUCHES AS V_CAMPAIGN_TOUCHES PRIMARY KEY (TOUCH_ID)
      COMMENT = 'Every campaign touch sent to a household in the last 12 months, with the response',
    CANDIDATES AS V_OFFER_CANDIDATES PRIMARY KEY (HOUSEHOLD_ID, OFFER_ID)
      COMMENT = 'Every active household and offer pair with eligibility rules, propensity and expected value'
  )
  RELATIONSHIPS (
    TOUCH_HOUSEHOLD AS TOUCHES (HOUSEHOLD_ID) REFERENCES HOUSEHOLDS,
    CANDIDATE_HOUSEHOLD AS CANDIDATES (HOUSEHOLD_ID) REFERENCES HOUSEHOLDS
  )
  DIMENSIONS (
    HOUSEHOLDS.HOUSEHOLD AS HOUSEHOLD_ID COMMENT = 'Household ID such as H00417',
    HOUSEHOLDS.NAME AS HOUSEHOLD_NAME COMMENT = 'Household display name',
    HOUSEHOLDS.HH_SEGMENT AS SEGMENT COMMENT = 'Value segment'
      SAMPLE_VALUES ('Mass market', 'Mass affluent', 'Affluent', 'Small business owner'),
    HOUSEHOLDS.HH_MARKETING_SEGMENT AS MARKETING_SEGMENT COMMENT = 'Value segment and age band of the primary customer, e.g. Mass market · under 35',
    HOUSEHOLDS.HH_REGION AS REGION COMMENT = 'Region',
    HOUSEHOLDS.HH_STATUS AS STATUS COMMENT = 'Active or Attrited' SAMPLE_VALUES ('Active', 'Attrited'),
    HOUSEHOLDS.FALLING_BALANCES AS BALANCES_FALLING COMMENT = 'TRUE when deposits fell more than 5% in each of the last three months',
    HOUSEHOLDS.HOLDS_CD AS HAS_CD COMMENT = '1 if the household holds a CD today',
    HOUSEHOLDS.HOLDS_MORTGAGE AS HAS_MORTGAGE COMMENT = '1 if the household holds a mortgage today',
    HOUSEHOLDS.HOLDS_CARD AS HAS_CARD COMMENT = '1 if the household holds a credit card today',
    HOUSEHOLDS.LIFE_EVENT AS STATUS = 'Active' AND NEW_PAYROLL_3M > 0 AND HOME_PURCHASE_3M > 0 AND HAS_MORTGAGE = 0
      COMMENT = 'TRUE for active households without a mortgage that show a new payroll source and home-purchase spend in the last three months',
    TOUCHES.CAMPAIGN AS CAMPAIGN_NAME COMMENT = 'Campaign name',
    TOUCHES.TOUCH_OFFER AS OFFER_NAME COMMENT = 'Offer promoted by the touch',
    TOUCHES.TOUCH_PRODUCT AS PRODUCT COMMENT = 'Product promoted: CD, SAVINGS, CARD, AUTO' SAMPLE_VALUES ('CD', 'SAVINGS', 'CARD', 'AUTO'),
    TOUCHES.TOUCH_CHANNEL AS CHANNEL COMMENT = 'Email, App banner, Direct mail',
    TOUCHES.TOUCH_SEGMENT AS MARKETING_SEGMENT COMMENT = 'Marketing segment of the household touched',
    TOUCHES.SENT AS SENT_DATE COMMENT = 'Date the touch was sent',
    TOUCHES.TOUCH_RESPONSE AS RESPONSE COMMENT = 'No response, Opened, Clicked or Accepted',
    CANDIDATES.CANDIDATE_OFFER AS OFFER_NAME COMMENT = 'Offer name, e.g. 13-month CD special'
      SAMPLE_VALUES ('13-month CD special', 'High-yield savings', 'Premium rewards card', 'Mortgage pre-approval', 'Auto loan pre-approval', 'Relationship review with a banker'),
    CANDIDATES.CANDIDATE_PRODUCT AS PRODUCT COMMENT = 'Offer product: CD, SAVINGS, CARD, AUTO, MORTGAGE, RETENTION',
    CANDIDATES.IS_ELIGIBLE AS ELIGIBLE COMMENT = 'TRUE when every eligibility rule passes (segment, minimum deposits, not already held, not fatigued)',
    CANDIDATES.REASON_TEXT AS REASON COMMENT = 'Plain-language reason for the offer'
  )
  METRICS (
    HOUSEHOLDS.HOUSEHOLD_COUNT AS COUNT(HOUSEHOLD_ID) COMMENT = 'Number of households',
    HOUSEHOLDS.TOTAL_DEPOSITS AS SUM(DEPOSITS) COMMENT = 'Deposits (checking, savings, CD) in USD at 2026-11-30',
    HOUSEHOLDS.AVG_CHURN_SCORE AS AVG(CHURN_SCORE) COMMENT = 'Average 3-month churn score (0 to 1)',
    HOUSEHOLDS.AVG_CD_PROPENSITY AS AVG(P_CD) COMMENT = 'Average 2-month propensity to open a CD',
    HOUSEHOLDS.ATTRITION_RATE AS AVG(IFF(STATUS = 'Attrited', 1, 0)) COMMENT = 'Share of households that closed their deposit accounts in the last 12 months',
    TOUCHES.TOUCH_COUNT AS COUNT(TOUCH_ID) COMMENT = 'Number of campaign touches sent',
    TOUCHES.RESPONSE_RATE AS AVG(RESPONDED) COMMENT = 'Share of touches clicked or accepted',
    TOUCHES.ACCEPT_RATE AS AVG(ACCEPTED) COMMENT = 'Share of touches accepted',
    CANDIDATES.CANDIDATE_COUNT AS COUNT(OFFER_ID) COMMENT = 'Number of household-offer pairs',
    CANDIDATES.AVG_PROPENSITY AS AVG(PROPENSITY) COMMENT = 'Average 2-month propensity for the offer product',
    CANDIDATES.TOTAL_EXPECTED_VALUE AS SUM(EXPECTED_VALUE) COMMENT = 'Expected value in USD: propensity x annual offer value'
  )
  COMMENT = 'Customer 360 and Next Best Action (synthetic data, as of 2026-11-30)';

CREATE OR REPLACE AGENT C360_AGENT
  COMMENT = 'Campaign insight assistant for relationship and marketing teams (synthetic data)'
  FROM SPECIFICATION $$
  models:
    orchestration: auto
  orchestration:
    budget:
      seconds: 60
      tokens: 16000
  instructions:
    response: |
      You help relationship and marketing teams plan campaigns. Always query the data before answering.
      Lead with the answer (a count or a short ranked list), then one or two sentences on how you got it.
      When listing households, show the household name, segment, deposits and the relevant score, at most 10 rows.
      Today is 2026-11-30 in this data set. Scores are illustrative model outputs on synthetic data; offer eligibility
      and fair-lending review remain the bank's responsibility. Never mention real companies.
    orchestration: Use the Analyst tool for every data question. For "should get an offer" questions, filter to eligible candidates and sort by expected value.
    sample_questions:
      - question: Which households with falling balances should get a CD offer?
      - question: Which segment has the lowest response rate to the premium card email?
      - question: How many households show a home-purchase life event and no mortgage campaign touch?
  tools:
    - tool_spec:
        type: cortex_analyst_text_to_sql
        name: Analyst
        description: Households, campaign touches and offer candidates
  tool_resources:
    Analyst:
      semantic_view: CUSTOMER_360_NBA.APP.C360_SV
      execution_environment:
        type: warehouse
        warehouse: C360_WH
  $$;

-- --------------------------------------------------------------------------
-- 10. Read access for the two app roles (owner's-rights views; masking still applies)
-- --------------------------------------------------------------------------
GRANT USAGE ON DATABASE CUSTOMER_360_NBA TO ROLE C360_BANKER_ROLE;
GRANT USAGE ON DATABASE CUSTOMER_360_NBA TO ROLE C360_MARKETING_ROLE;
GRANT USAGE ON SCHEMA CUSTOMER_360_NBA.APP TO ROLE C360_BANKER_ROLE;
GRANT USAGE ON SCHEMA CUSTOMER_360_NBA.APP TO ROLE C360_MARKETING_ROLE;
GRANT SELECT ON ALL VIEWS IN SCHEMA CUSTOMER_360_NBA.APP TO ROLE C360_BANKER_ROLE;
GRANT SELECT ON ALL VIEWS IN SCHEMA CUSTOMER_360_NBA.APP TO ROLE C360_MARKETING_ROLE;
GRANT SELECT, INSERT ON TABLE CUSTOMER_360_NBA.APP.NBA_ACTIONS TO ROLE C360_BANKER_ROLE;
GRANT SELECT, INSERT ON TABLE CUSTOMER_360_NBA.APP.NBA_ACTIONS TO ROLE C360_MARKETING_ROLE;
GRANT SELECT ON SEMANTIC VIEW CUSTOMER_360_NBA.APP.C360_SV TO ROLE C360_BANKER_ROLE;
GRANT SELECT ON SEMANTIC VIEW CUSTOMER_360_NBA.APP.C360_SV TO ROLE C360_MARKETING_ROLE;
GRANT USAGE ON AGENT CUSTOMER_360_NBA.APP.C360_AGENT TO ROLE C360_BANKER_ROLE;
GRANT USAGE ON AGENT CUSTOMER_360_NBA.APP.C360_AGENT TO ROLE C360_MARKETING_ROLE;
-- Live re-scoring in the household view runs the registered models under the app role.
GRANT USAGE ON SCHEMA CUSTOMER_360_NBA.ML TO ROLE C360_BANKER_ROLE;
GRANT USAGE ON SCHEMA CUSTOMER_360_NBA.ML TO ROLE C360_MARKETING_ROLE;
GRANT USAGE ON MODEL CUSTOMER_360_NBA.ML.CHURN_MODEL TO ROLE C360_BANKER_ROLE;
GRANT USAGE ON MODEL CUSTOMER_360_NBA.ML.CHURN_MODEL TO ROLE C360_MARKETING_ROLE;
GRANT USAGE ON MODEL CUSTOMER_360_NBA.ML.PROPENSITY_MODEL TO ROLE C360_BANKER_ROLE;
GRANT USAGE ON MODEL CUSTOMER_360_NBA.ML.PROPENSITY_MODEL TO ROLE C360_MARKETING_ROLE;

SELECT 'Setup complete' AS STATUS, (SELECT COUNT(*) FROM CUSTOMER_360_NBA.APP.V_NBA_QUEUE) AS QUEUE_ROWS;
