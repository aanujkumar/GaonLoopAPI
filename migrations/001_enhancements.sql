-- GaonLoop migration 001: additive only. No existing table is dropped, truncated or renamed.
-- Safe to run repeatedly (every statement is guarded). Batches are separated by GO.
-- Applied automatically on server start by init.js, or run manually in SSMS / sqlcmd.

IF OBJECT_ID('dbo.SchemaMigrations','U') IS NULL CREATE TABLE dbo.SchemaMigrations(Name NVARCHAR(100) NOT NULL PRIMARY KEY, AppliedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
-- ===== Users: new nullable / defaulted columns =====
IF COL_LENGTH('dbo.Users','PhotoUrl') IS NULL ALTER TABLE dbo.Users ADD PhotoUrl NVARCHAR(300) NULL;
IF COL_LENGTH('dbo.Users','PhoneVerified') IS NULL ALTER TABLE dbo.Users ADD PhoneVerified BIT NOT NULL CONSTRAINT DF_Users_PhoneVerified DEFAULT 0;
IF COL_LENGTH('dbo.Users','PhoneVerifiedAt') IS NULL ALTER TABLE dbo.Users ADD PhoneVerifiedAt DATETIME2 NULL;
IF COL_LENGTH('dbo.Users','IdentityVerified') IS NULL ALTER TABLE dbo.Users ADD IdentityVerified BIT NOT NULL CONSTRAINT DF_Users_IdentityVerified DEFAULT 0;
IF COL_LENGTH('dbo.Users','ProviderVerified') IS NULL ALTER TABLE dbo.Users ADD ProviderVerified BIT NOT NULL CONSTRAINT DF_Users_ProviderVerified DEFAULT 0;
IF COL_LENGTH('dbo.Users','Bio') IS NULL ALTER TABLE dbo.Users ADD Bio NVARCHAR(300) NULL;
IF COL_LENGTH('dbo.Users','ShowVillage') IS NULL ALTER TABLE dbo.Users ADD ShowVillage BIT NOT NULL CONSTRAINT DF_Users_ShowVillage DEFAULT 1;
IF COL_LENGTH('dbo.Users','ShowBadges') IS NULL ALTER TABLE dbo.Users ADD ShowBadges BIT NOT NULL CONSTRAINT DF_Users_ShowBadges DEFAULT 1;
IF COL_LENGTH('dbo.Users','ProfilePublic') IS NULL ALTER TABLE dbo.Users ADD ProfilePublic BIT NOT NULL CONSTRAINT DF_Users_ProfilePublic DEFAULT 1;
GO
-- ===== OTP codes (hashed, expiring) =====
IF OBJECT_ID('dbo.OtpCodes','U') IS NULL CREATE TABLE dbo.OtpCodes(
  Id INT IDENTITY PRIMARY KEY, UserId INT NOT NULL REFERENCES dbo.Users(Id) ON DELETE CASCADE, Phone NVARCHAR(30) NOT NULL,
  CodeHash NVARCHAR(100) NOT NULL, ExpiresAt DATETIME2 NOT NULL, Attempts INT NOT NULL DEFAULT 0, ConsumedAt DATETIME2 NULL,
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
-- ===== Identity / provider verification requests (documents are stored privately, never under /uploads) =====
IF OBJECT_ID('dbo.Verifications','U') IS NULL CREATE TABLE dbo.Verifications(
  Id INT IDENTITY PRIMARY KEY, UserId INT NOT NULL REFERENCES dbo.Users(Id) ON DELETE CASCADE,
  Kind NVARCHAR(20) NOT NULL CONSTRAINT CK_Verif_Kind CHECK (Kind IN ('identity','provider')),
  DocType NVARCHAR(40) NULL, DocFile NVARCHAR(200) NULL, Note NVARCHAR(500) NULL,
  Status NVARCHAR(20) NOT NULL DEFAULT 'pending' CONSTRAINT CK_Verif_Status CHECK (Status IN ('pending','approved','rejected')),
  ReviewedBy INT NULL, ReviewNote NVARCHAR(300) NULL, ReviewedAt DATETIME2 NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
-- ===== Reports (user, listing, review, post, comment, village) and blocks =====
IF OBJECT_ID('dbo.Reports','U') IS NULL CREATE TABLE dbo.Reports(
  Id INT IDENTITY PRIMARY KEY, TargetType NVARCHAR(20) NOT NULL, TargetId INT NOT NULL, ReporterId INT NOT NULL REFERENCES dbo.Users(Id) ON DELETE CASCADE,
  Reason NVARCHAR(40) NOT NULL, Details NVARCHAR(500) NULL, Status NVARCHAR(20) NOT NULL DEFAULT 'open',
  ResolvedBy INT NULL, ResolvedAt DATETIME2 NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_Reports UNIQUE(TargetType, TargetId, ReporterId));
GO
IF OBJECT_ID('dbo.UserBlocks','U') IS NULL CREATE TABLE dbo.UserBlocks(
  BlockerId INT NOT NULL REFERENCES dbo.Users(Id) ON DELETE CASCADE, BlockedId INT NOT NULL REFERENCES dbo.Users(Id),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), PRIMARY KEY(BlockerId, BlockedId));
GO
-- ===== Listing extras: structured service / marketplace / requirement / directory fields (1:1 with Listings) =====
IF OBJECT_ID('dbo.ListingExtra','U') IS NULL CREATE TABLE dbo.ListingExtra(
  ListingId INT NOT NULL PRIMARY KEY REFERENCES dbo.Listings(Id) ON DELETE CASCADE,
  Category NVARCHAR(60) NULL, Subcategory NVARCHAR(60) NULL, Description NVARCHAR(2000) NULL,
  Price DECIMAL(12,2) NULL, PriceUnit NVARCHAR(30) NULL, Availability NVARCHAR(20) NULL,
  ItemCondition NVARCHAR(20) NULL, BookingMode NVARCHAR(10) NULL,
  Budget DECIMAL(12,2) NULL, NeededBy DATETIME2 NULL, ContactPref NVARCHAR(20) NULL, IsClosed BIT NOT NULL DEFAULT 0,
  UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
IF OBJECT_ID('dbo.ListingImages','U') IS NULL CREATE TABLE dbo.ListingImages(
  Id INT IDENTITY PRIMARY KEY, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE, Url NVARCHAR(300) NOT NULL, SortOrder INT NOT NULL DEFAULT 0);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_ListingImages_Listing') CREATE INDEX IX_ListingImages_Listing ON dbo.ListingImages(ListingId);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_ListingExtra_Category') CREATE INDEX IX_ListingExtra_Category ON dbo.ListingExtra(Category);
GO
-- ===== Ratings & reviews =====
IF OBJECT_ID('dbo.ListingReviews','U') IS NULL CREATE TABLE dbo.ListingReviews(
  Id INT IDENTITY PRIMARY KEY, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE, UserId INT NOT NULL REFERENCES dbo.Users(Id),
  Overall TINYINT NOT NULL CONSTRAINT CK_Rev_Overall CHECK (Overall BETWEEN 1 AND 5),
  Quality TINYINT NULL CONSTRAINT CK_Rev_Quality CHECK (Quality BETWEEN 1 AND 5),
  Behaviour TINYINT NULL CONSTRAINT CK_Rev_Behaviour CHECK (Behaviour BETWEEN 1 AND 5),
  Timeliness TINYINT NULL CONSTRAINT CK_Rev_Timeliness CHECK (Timeliness BETWEEN 1 AND 5),
  Pricing TINYINT NULL CONSTRAINT CK_Rev_Pricing CHECK (Pricing BETWEEN 1 AND 5),
  Body NVARCHAR(1000) NULL, VerifiedInteraction BIT NOT NULL DEFAULT 0,
  Status NVARCHAR(12) NOT NULL DEFAULT 'published' CONSTRAINT CK_Rev_Status CHECK (Status IN ('published','hidden')),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_Review_OnePerUser UNIQUE(ListingId, UserId));
GO
-- ===== Bookings =====
IF OBJECT_ID('dbo.Bookings','U') IS NULL CREATE TABLE dbo.Bookings(
  Id INT IDENTITY PRIMARY KEY, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE,
  RequesterId INT NOT NULL REFERENCES dbo.Users(Id), ProviderId INT NOT NULL REFERENCES dbo.Users(Id),
  BookingDate DATE NOT NULL, StartTime NVARCHAR(5) NULL, Note NVARCHAR(300) NULL,
  Status NVARCHAR(12) NOT NULL DEFAULT 'pending' CONSTRAINT CK_Book_Status CHECK (Status IN ('pending','accepted','rejected','cancelled','completed')),
  StatusNote NVARCHAR(300) NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Bookings_Requester') CREATE INDEX IX_Bookings_Requester ON dbo.Bookings(RequesterId, Status);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Bookings_Provider') CREATE INDEX IX_Bookings_Provider ON dbo.Bookings(ProviderId, Status);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Bookings_Slot') CREATE INDEX IX_Bookings_Slot ON dbo.Bookings(ListingId, BookingDate);
GO
-- ===== Villages =====
IF OBJECT_ID('dbo.VillageInfo','U') IS NULL CREATE TABLE dbo.VillageInfo(
  ListingId INT NOT NULL PRIMARY KEY REFERENCES dbo.Listings(Id) ON DELETE CASCADE,
  State NVARCHAR(60) NULL, District NVARCHAR(80) NULL, Tehsil NVARCHAR(80) NULL, Pincode NVARCHAR(10) NULL,
  Population INT NULL, About NVARCHAR(2000) NULL, VerifiedAt DATETIME2 NULL, VerifiedBy INT NULL, RepresentativeId INT NULL,
  UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_VillageInfo_Place') CREATE INDEX IX_VillageInfo_Place ON dbo.VillageInfo(State, District, Tehsil);
GO
IF OBJECT_ID('dbo.VillagePhotos','U') IS NULL CREATE TABLE dbo.VillagePhotos(
  Id INT IDENTITY PRIMARY KEY, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE, UserId INT NOT NULL REFERENCES dbo.Users(Id),
  Url NVARCHAR(300) NOT NULL, Caption NVARCHAR(200) NULL, Status NVARCHAR(12) NOT NULL DEFAULT 'pending', CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
IF OBJECT_ID('dbo.VillageClaims','U') IS NULL CREATE TABLE dbo.VillageClaims(
  Id INT IDENTITY PRIMARY KEY, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE, UserId INT NOT NULL REFERENCES dbo.Users(Id),
  Message NVARCHAR(500) NULL, Status NVARCHAR(12) NOT NULL DEFAULT 'pending', ReviewedBy INT NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_VillageClaim UNIQUE(ListingId, UserId));
GO
IF OBJECT_ID('dbo.VillageCorrections','U') IS NULL CREATE TABLE dbo.VillageCorrections(
  Id INT IDENTITY PRIMARY KEY, ListingId INT NOT NULL REFERENCES dbo.Listings(Id) ON DELETE CASCADE, UserId INT NOT NULL REFERENCES dbo.Users(Id),
  Field NVARCHAR(40) NOT NULL, Suggestion NVARCHAR(500) NOT NULL, Status NVARCHAR(12) NOT NULL DEFAULT 'pending', ReviewedBy INT NULL,
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
-- ===== Community feed =====
IF OBJECT_ID('dbo.Posts','U') IS NULL CREATE TABLE dbo.Posts(
  Id INT IDENTITY PRIMARY KEY, UserId INT NOT NULL REFERENCES dbo.Users(Id),
  Kind NVARCHAR(20) NOT NULL, Village NVARCHAR(100) NULL, Title NVARCHAR(200) NULL, Body NVARCHAR(2000) NOT NULL,
  EventDate DATETIME2 NULL, Status NVARCHAR(12) NOT NULL DEFAULT 'published' CONSTRAINT CK_Post_Status CHECK (Status IN ('published','hidden')),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Posts_Feed') CREATE INDEX IX_Posts_Feed ON dbo.Posts(Status, Village, Id DESC);
GO
IF OBJECT_ID('dbo.PostMedia','U') IS NULL CREATE TABLE dbo.PostMedia(
  Id INT IDENTITY PRIMARY KEY, PostId INT NOT NULL REFERENCES dbo.Posts(Id) ON DELETE CASCADE, Url NVARCHAR(300) NOT NULL, MediaType NVARCHAR(10) NOT NULL DEFAULT 'image');
GO
IF OBJECT_ID('dbo.PostLikes','U') IS NULL CREATE TABLE dbo.PostLikes(
  PostId INT NOT NULL REFERENCES dbo.Posts(Id) ON DELETE CASCADE, UserId INT NOT NULL REFERENCES dbo.Users(Id), PRIMARY KEY(PostId, UserId));
GO
IF OBJECT_ID('dbo.PostSaves','U') IS NULL CREATE TABLE dbo.PostSaves(
  PostId INT NOT NULL REFERENCES dbo.Posts(Id) ON DELETE CASCADE, UserId INT NOT NULL REFERENCES dbo.Users(Id), PRIMARY KEY(PostId, UserId));
GO
IF OBJECT_ID('dbo.PostComments','U') IS NULL CREATE TABLE dbo.PostComments(
  Id INT IDENTITY PRIMARY KEY, PostId INT NOT NULL REFERENCES dbo.Posts(Id) ON DELETE CASCADE, UserId INT NOT NULL REFERENCES dbo.Users(Id),
  Body NVARCHAR(500) NOT NULL, Status NVARCHAR(12) NOT NULL DEFAULT 'published', CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
-- ===== Village problem reports / complaint tracking =====
IF OBJECT_ID('dbo.Complaints','U') IS NULL CREATE TABLE dbo.Complaints(
  Id INT IDENTITY PRIMARY KEY, UserId INT NOT NULL REFERENCES dbo.Users(Id), Village NVARCHAR(100) NOT NULL,
  Category NVARCHAR(30) NOT NULL, Title NVARCHAR(200) NOT NULL, Description NVARCHAR(2000) NULL, LocationText NVARCHAR(300) NULL, Lat FLOAT NULL, Lng FLOAT NULL,
  Status NVARCHAR(20) NOT NULL DEFAULT 'submitted' CONSTRAINT CK_Complaint_Status CHECK (Status IN ('submitted','under_review','in_progress','resolved','rejected')),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Complaints_Village') CREATE INDEX IX_Complaints_Village ON dbo.Complaints(Village, Status);
GO
IF OBJECT_ID('dbo.ComplaintImages','U') IS NULL CREATE TABLE dbo.ComplaintImages(
  Id INT IDENTITY PRIMARY KEY, ComplaintId INT NOT NULL REFERENCES dbo.Complaints(Id) ON DELETE CASCADE, Url NVARCHAR(300) NOT NULL);
GO
IF OBJECT_ID('dbo.ComplaintUpdates','U') IS NULL CREATE TABLE dbo.ComplaintUpdates(
  Id INT IDENTITY PRIMARY KEY, ComplaintId INT NOT NULL REFERENCES dbo.Complaints(Id) ON DELETE CASCADE, Status NVARCHAR(20) NOT NULL,
  Note NVARCHAR(500) NULL, ByUserId INT NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
-- ===== Farmer corner: staff-curated tips / crop notes, each with a named source =====
IF OBJECT_ID('dbo.FarmerContent','U') IS NULL CREATE TABLE dbo.FarmerContent(
  Id INT IDENTITY PRIMARY KEY, Kind NVARCHAR(10) NOT NULL CONSTRAINT CK_Farmer_Kind CHECK (Kind IN ('tip','crop')),
  Title NVARCHAR(200) NOT NULL, Body NVARCHAR(2000) NOT NULL, Crop NVARCHAR(60) NULL, Season NVARCHAR(30) NULL,
  SourceName NVARCHAR(150) NOT NULL, SourceUrl NVARCHAR(300) NULL, CreatedBy INT NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM dbo.SchemaMigrations WHERE Name='001_enhancements') INSERT INTO dbo.SchemaMigrations(Name) VALUES('001_enhancements');
GO
