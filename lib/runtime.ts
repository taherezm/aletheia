export const assetUrl = (path: string) => `${process.env.NEXT_PUBLIC_BASE_PATH || ""}${path}`;

export const explanationEndpoint = process.env.NEXT_PUBLIC_EXPLANATION_ENDPOINT
  || (process.env.NEXT_PUBLIC_STATIC_EXPORT === "true" ? null : assetUrl("/api/explain"));
