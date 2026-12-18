-- Nullable for curated content and historical duplicates. Retain every original record.
ALTER TABLE reviews ADD COLUMN customerSubmission BOOLEAN NULL;
UPDATE reviews r
JOIN (
  SELECT productId,userId,MAX(id) AS chosen
  FROM reviews oldReview
  WHERE userId IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM audit_logs a WHERE a.entityId=oldReview.id AND a.entityType='review' AND a.action='REVIEW_CREATED'
  )
  GROUP BY productId,userId
) owned ON owned.chosen=r.id
SET r.customerSubmission=TRUE;
CREATE UNIQUE INDEX reviews_productId_userId_customerSubmission_key
  ON reviews(productId,userId,customerSubmission);
