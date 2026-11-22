-- Sample seed data for testing
-- Run AFTER the migration and AFTER creating the first admin user via Supabase Auth

-- Sample customers
INSERT INTO customers (name, mobile, village, district, address) VALUES
('Ramesh Kumar', '9876543210', 'Velur', 'Namakkal', '12 Main Street, Velur'),
('Suresh Babu', '9123456780', 'Rasipuram', 'Namakkal', '45 Gandhi Road, Rasipuram'),
('Murugan Pillai', '9988776655', 'Tiruchengode', 'Namakkal', '8 Cross Street, Tiruchengode');

-- Sample vehicles
INSERT INTO vehicles (reg_number, name, make_model) VALUES
('TN33 AB 1234', 'Rig 1', 'Atlas Copco T45'),
('TN33 CD 5678', 'Rig 2', 'Halco 410');

-- Sample fuel supplier
INSERT INTO fuel_suppliers (name, contact, address) VALUES
('Sri Murugan Petroleum', '9876500000', 'NH-44, Namakkal');

-- Sample pipe categories
INSERT INTO pipe_categories (name, description) VALUES
('MS Pipe', 'Mild Steel Pipes for casing'),
('PVC Casing', 'PVC casing pipes');

-- Sample pipe types
INSERT INTO pipe_types (category_id, name, size, length_per_piece, unit)
SELECT id, '6 inch MS Pipe 3m', '6 inch', 3.0, 'piece' FROM pipe_categories WHERE name = 'MS Pipe'
UNION ALL
SELECT id, '4 inch MS Pipe 3m', '4 inch', 3.0, 'piece' FROM pipe_categories WHERE name = 'MS Pipe'
UNION ALL
SELECT id, '6 inch PVC Casing 3m', '6 inch', 3.0, 'piece' FROM pipe_categories WHERE name = 'PVC Casing';
