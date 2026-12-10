-- Independent role assignment controlled by database operators.
CREATE TABLE agent_roles (
 user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 password_hash text NOT NULL,
 role text NOT NULL CHECK (role = 'super_admin')
);
