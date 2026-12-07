-- Android phones (Firebase Cloud Messaging) next to iPhones: which push service a row's token belongs to.
ALTER TABLE devices ADD COLUMN platform TEXT NOT NULL DEFAULT 'apns'; -- apns | fcm
