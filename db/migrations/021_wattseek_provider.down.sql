DELETE FROM providers WHERE code='wattseek' AND NOT EXISTS (SELECT 1 FROM vendor_accounts WHERE vendor='wattseek');
