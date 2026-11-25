-- The initial migration already creates Role_name_unique_active and
-- Permission_path_method_unique_active for rows where deletedAt IS NULL.
-- Remove the global index left by Role.name @unique on existing databases.
DROP INDEX IF EXISTS "Role_name_key";
