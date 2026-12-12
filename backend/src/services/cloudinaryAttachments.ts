import { v2 as cloudinary } from "cloudinary";
import { ENV } from "../config/env";

type CloudinaryAttachment = Record<string, unknown>;

const getResourceType = (attachment: CloudinaryAttachment) => {
  const storedType = attachment.resourceType;
  if (storedType === "image" || storedType === "video" || storedType === "raw") {
    return storedType;
  }

  if (typeof attachment.url !== "string") return undefined;
  const match = /^https:\/\/res\.cloudinary\.com\/[^/]+\/(image|video|raw)\/upload\//.exec(attachment.url);
  const resourceType = match?.[1];
  return resourceType === "image" || resourceType === "video" || resourceType === "raw"
    ? resourceType
    : undefined;
};

export const downloadCloudinaryAttachment = async (
  attachment: CloudinaryAttachment,
  fileName: string,
) => {
  if (
    !ENV.CLOUDINARY_CLOUD_NAME ||
    !ENV.CLOUDINARY_API_KEY ||
    !ENV.CLOUDINARY_API_SECRET
  ) {
    throw new Error("Cloudinary is not configured");
  }

  cloudinary.config({
    cloud_name: ENV.CLOUDINARY_CLOUD_NAME,
    api_key: ENV.CLOUDINARY_API_KEY,
    api_secret: ENV.CLOUDINARY_API_SECRET,
  });

  let assetId = typeof attachment.assetId === "string"
    ? attachment.assetId
    : undefined;
  const publicId = typeof attachment.publicId === "string"
    ? attachment.publicId
    : undefined;

  if (!assetId && publicId) {
    const resourceType = getResourceType(attachment);
    if (!resourceType) {
      throw new Error("Attachment is not stored in Cloudinary");
    }

    const resource = await cloudinary.api.resource(publicId, {
      resource_type: resourceType,
      type: "upload",
    });
    assetId = typeof resource.asset_id === "string" ? resource.asset_id : undefined;
  }

  if (!assetId) {
    throw new Error("Attachment is not stored in Cloudinary");
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signedParams = {
    asset_id: assetId,
    attachment: true,
    target_filename: fileName,
    timestamp,
  };
  const signature = cloudinary.utils.api_sign_request(
    signedParams,
    ENV.CLOUDINARY_API_SECRET,
  );
  const downloadUrl = new URL(
    cloudinary.utils.api_url("download", { resource_type: "asset" }),
  );
  Object.entries({
    ...signedParams,
    api_key: ENV.CLOUDINARY_API_KEY,
    signature,
  }).forEach(([key, value]) => downloadUrl.searchParams.set(key, String(value)));

  const response = await fetch(downloadUrl);
  if (!response.ok) {
    throw new Error(`Cloudinary attachment download failed (${response.status})`);
  }

  return Buffer.from(await response.arrayBuffer());
};
