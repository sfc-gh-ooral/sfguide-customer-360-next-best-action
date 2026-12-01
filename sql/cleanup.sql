-- ============================================================================
-- Customer 360 and Next Best Action: cleanup
-- Drops everything sql/setup.sql created: the database (tables, views, Dynamic
-- Tables including the Feature Store's, models, procedures, masking policies,
-- semantic view and agent), the warehouse and the three roles. Nothing else.
-- Safe to run more than once. C360_ROLE is granted to SYSADMIN, so ACCOUNTADMIN
-- can drop the objects it owns.
-- ============================================================================
USE ROLE ACCOUNTADMIN;
DROP DATABASE IF EXISTS CUSTOMER_360_NBA;
DROP WAREHOUSE IF EXISTS C360_WH;
DROP ROLE IF EXISTS C360_MARKETING_ROLE;
DROP ROLE IF EXISTS C360_BANKER_ROLE;
DROP ROLE IF EXISTS C360_ROLE;

SHOW DATABASES LIKE 'CUSTOMER_360_NBA';
SHOW WAREHOUSES LIKE 'C360_WH';
SHOW ROLES LIKE 'C360%';
