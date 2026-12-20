// Responsibility: define the media API's shared request and response types; next, update them with the agreed API contract.
export type CreateUploadUrlRequest = {
  contentType: string;
  size: number;
};

export type CreateUploadUrlResponse = {
  uploadUrl: string;
  key: string;
  imageUrl: string;
  expiresInSeconds: number;
};
