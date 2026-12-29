import redis from "../../../../config/redis.js";

import {
  SPOTLIGHT_PAGE_SIZE,
  SPOTLIGHT_TTL,
} from "../spotlightConfig/spotlightConfig.js";


const buildCacheKey = ({
  type,
  region,
  country,
}) => {
  if (type === "global") {
    return "spotlight:global";
  }

  if (type === "regional") {
    return `spotlight:regional:${region}`;
  }

  if (type === "local") {
    return `spotlight:local:${country}`;
  }

  throw new Error(`Invalid Spotlight type: ${type}`);
};


const parseRedisValue = (value) => {
  if (!value) return null;

  return typeof value === "string"
    ? JSON.parse(value)
    : value;
};


const cacheSpotlightPerformances = async ({
  performances,
  type,
  region = null,
  country = null,
}) => {
  const baseKey = buildCacheKey({
    type,
    region,
    country,
  });

  const ttl = SPOTLIGHT_TTL[type];

  if (!ttl) {
    throw new Error(`Missing Spotlight TTL for type: ${type}`);
  }

  // 1. Read previous metadata before replacing it
  const previousMeta = parseRedisValue(
    await redis.get(`${baseKey}:meta`)
  );

  // Existing caches have totalPages, so this also cleans
  // the old 15-item pagination layout.
  const previousTotalPages =
    Number(previousMeta?.totalPages) || 0;

  const oldPageCount = previousMeta
    ? previousTotalPages
    : 50; // Legacy fallback for caches without metadata.

  // 2. Remove previous pages
  if (oldPageCount > 0) {
    const oldKeys = Array.from(
      { length: oldPageCount },
      (_, index) => `${baseKey}:page:${index + 1}`
    );

    await redis.del(...oldKeys);
  }

  // 3. Create new pages
  const totalItems = performances.length;

  const totalPages = Math.ceil(
    totalItems / SPOTLIGHT_PAGE_SIZE
  );

  for (let page = 1; page <= totalPages; page++) {
    const start = (page - 1) * SPOTLIGHT_PAGE_SIZE;

    const pageData = performances.slice(
      start,
      start + SPOTLIGHT_PAGE_SIZE
    );

    await redis.set(
      `${baseKey}:page:${page}`,
      JSON.stringify(pageData),
      {
        ex: ttl,
      }
    );
  }

  // 4. Write metadata last
  const metadata = {
    totalPages,
    totalItems,
    pageSize: SPOTLIGHT_PAGE_SIZE,
    updatedAt: new Date(),
  };

  await redis.set(
    `${baseKey}:meta`,
    JSON.stringify(metadata),
    {
      ex: ttl,
    }
  );

  return metadata;
};

export default cacheSpotlightPerformances;