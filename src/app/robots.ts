import type { MetadataRoute } from "next";

/** Kids' names are public by the owner's choice, but search engines must not list the site. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
