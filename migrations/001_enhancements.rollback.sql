-- ROLLBACK for 001_enhancements.sql. MANUAL USE ONLY (the app never runs this file).
-- It removes ONLY objects that migration 001 created. Original tables (Users, Listings, SavedItems, Responses,
-- Notifications, Applications) and all their rows are kept. Data in the NEW tables will be lost: back up first.
IF OBJECT_ID('dbo.FarmerContent','U') IS NOT NULL DROP TABLE dbo.FarmerContent;
IF OBJECT_ID('dbo.ComplaintUpdates','U') IS NOT NULL DROP TABLE dbo.ComplaintUpdates;
IF OBJECT_ID('dbo.ComplaintImages','U') IS NOT NULL DROP TABLE dbo.ComplaintImages;
IF OBJECT_ID('dbo.Complaints','U') IS NOT NULL DROP TABLE dbo.Complaints;
IF OBJECT_ID('dbo.PostComments','U') IS NOT NULL DROP TABLE dbo.PostComments;
IF OBJECT_ID('dbo.PostSaves','U') IS NOT NULL DROP TABLE dbo.PostSaves;
IF OBJECT_ID('dbo.PostLikes','U') IS NOT NULL DROP TABLE dbo.PostLikes;
IF OBJECT_ID('dbo.PostMedia','U') IS NOT NULL DROP TABLE dbo.PostMedia;
IF OBJECT_ID('dbo.Posts','U') IS NOT NULL DROP TABLE dbo.Posts;
IF OBJECT_ID('dbo.VillageCorrections','U') IS NOT NULL DROP TABLE dbo.VillageCorrections;
IF OBJECT_ID('dbo.VillageClaims','U') IS NOT NULL DROP TABLE dbo.VillageClaims;
IF OBJECT_ID('dbo.VillagePhotos','U') IS NOT NULL DROP TABLE dbo.VillagePhotos;
IF OBJECT_ID('dbo.VillageInfo','U') IS NOT NULL DROP TABLE dbo.VillageInfo;
IF OBJECT_ID('dbo.Bookings','U') IS NOT NULL DROP TABLE dbo.Bookings;
IF OBJECT_ID('dbo.ListingReviews','U') IS NOT NULL DROP TABLE dbo.ListingReviews;
IF OBJECT_ID('dbo.ListingImages','U') IS NOT NULL DROP TABLE dbo.ListingImages;
IF OBJECT_ID('dbo.ListingExtra','U') IS NOT NULL DROP TABLE dbo.ListingExtra;
IF OBJECT_ID('dbo.UserBlocks','U') IS NOT NULL DROP TABLE dbo.UserBlocks;
IF OBJECT_ID('dbo.Reports','U') IS NOT NULL DROP TABLE dbo.Reports;
IF OBJECT_ID('dbo.Verifications','U') IS NOT NULL DROP TABLE dbo.Verifications;
IF OBJECT_ID('dbo.OtpCodes','U') IS NOT NULL DROP TABLE dbo.OtpCodes;
-- Added Users columns (each has a default constraint that must be dropped first)
DECLARE @c NVARCHAR(200), @sql NVARCHAR(MAX);
DECLARE cur CURSOR FOR SELECT name FROM sys.default_constraints WHERE parent_object_id=OBJECT_ID('dbo.Users')
  AND name IN ('DF_Users_PhoneVerified','DF_Users_IdentityVerified','DF_Users_ProviderVerified','DF_Users_ShowVillage','DF_Users_ShowBadges','DF_Users_ProfilePublic');
OPEN cur; FETCH NEXT FROM cur INTO @c;
WHILE @@FETCH_STATUS=0 BEGIN SET @sql='ALTER TABLE dbo.Users DROP CONSTRAINT '+QUOTENAME(@c); EXEC(@sql); FETCH NEXT FROM cur INTO @c; END
CLOSE cur; DEALLOCATE cur;
IF COL_LENGTH('dbo.Users','PhotoUrl') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN PhotoUrl;
IF COL_LENGTH('dbo.Users','PhoneVerified') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN PhoneVerified;
IF COL_LENGTH('dbo.Users','PhoneVerifiedAt') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN PhoneVerifiedAt;
IF COL_LENGTH('dbo.Users','IdentityVerified') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN IdentityVerified;
IF COL_LENGTH('dbo.Users','ProviderVerified') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN ProviderVerified;
IF COL_LENGTH('dbo.Users','Bio') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN Bio;
IF COL_LENGTH('dbo.Users','ShowVillage') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN ShowVillage;
IF COL_LENGTH('dbo.Users','ShowBadges') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN ShowBadges;
IF COL_LENGTH('dbo.Users','ProfilePublic') IS NOT NULL ALTER TABLE dbo.Users DROP COLUMN ProfilePublic;
DELETE FROM dbo.SchemaMigrations WHERE Name='001_enhancements';
