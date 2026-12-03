import "server-only";
import { getActiveWorkspaceContext } from "./workspace-access";
import type { Media, PortfolioItem, PortfolioProfile, PortfolioProject } from "./portfolio";
import {
  clientBrandAssetSchema,
  clientBrandSocialAccountsSchema,
  type ClientBrandAsset,
} from "./client-brand-profile";

type Context = NonNullable<Awaited<ReturnType<typeof getActiveWorkspaceContext>>>;
type PortfolioSection = "work" | "brand" | "projects" | "performance" | "media" | "manage" | "item-edit";

async function allRows<T>(
  query: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: unknown;
  }>,
) {
  const rows: T[] = [];

  for (let from = 0; ; from += 1000) {
    const to = from + 999;
    const result = await query(from, to);

    if (result.error) {
      console.error("[PORTFOLIO QUERY ERROR]", {
        from,
        to,
        error: result.error,
      });
      throw new Error("Portfolio data unavailable");
    }

    rows.push(...(result.data ?? []));

    if (!result.data || result.data.length < 1000) {
      return rows;
    }
  }
}

async function mediaForIds(ctx: Context, clientId: string, ids: string[]) {
  const uniqueIds = [...new Set(ids)];
  const batches = Array.from(
    { length: Math.ceil(uniqueIds.length / 100) },
    (_, index) => uniqueIds.slice(index * 100, (index + 1) * 100),
  );

  const results = await Promise.all(
    batches.map((batch) => mediaQuery(ctx, clientId).in("id", batch)),
  );

  const failed = results.find((result) => result.error);
  if (failed?.error) {
    console.error("[PORTFOLIO MEDIA ERROR]", failed.error);
    throw new Error("Portfolio media unavailable");
  }

  return results.flatMap((result) => result.data ?? []);
}

function mediaQuery(ctx: Context, clientId: string) {
  return ctx.supabase
    .from("agency_documents")
    .select("id,name,mime_type,drive_file_id")
    .eq("client_id", clientId)
    .is("archived_at", null)
    .not("drive_file_id", "is", null)
    .or("mime_type.like.image/%,mime_type.like.video/%")
    .order("uploaded_at")
    .order("id");
}

export async function loadPortfolio(
  ctx: Context,
  clientId: string,
  section: PortfolioSection = "manage",
) {
  const loadItems = ["work", "projects", "manage"].includes(section);
  const loadProjects = ["work", "projects", "manage", "item-edit"].includes(section);
  const loadAllMedia = ["media", "manage", "item-edit"].includes(section);
  const loadContents = ["manage", "item-edit"].includes(section);
  const loadPerformances = section === "performance";

  const [
    profile,
    brief,
    items,
    projects,
    media,
    contents,
    performances,
    brandAssets,
  ] = await Promise.all([
    ctx.supabase
      .from("client_portfolio_profiles")
      .select(
        "description,services,colors,typography,visual_direction,links,references_text,logo_document_id,cover_document_id,tagline,website,whatsapp,city,province,country,social_accounts,heading_font,body_font,typography_notes",
      )
      .eq("client_id", clientId)
      .maybeSingle(),

    ctx.supabase
      .from("client_briefs")
      .select(
        "brand_description,brand_positioning,target_audience,visual_direction,website_links,existing_social_media,visual_references,brand_voice,differentiation,competitors",
      )
      .eq("client_id", clientId)
      .maybeSingle(),

    loadItems
      ? allRows((from, to) =>
          ctx.supabase
            .from("client_portfolio_items")
            .select(
              "id,title,description,category,project_id,content_id,completed_on,platform,publication_status,document_ids,featured,sort_order,archived_at",
            )
            .eq("client_id", clientId)
            .order("featured", { ascending: false })
            .order("sort_order")
            .order("id")
            .range(from, to),
        )
      : Promise.resolve([] as PortfolioItem[]),

    loadProjects
      ? allRows((from, to) =>
          ctx.supabase
            .from("client_portfolio_projects")
            .select(
              "id,name,description,objective,concept,deliverables,starts_on,ends_on,archived_at",
            )
            .eq("client_id", clientId)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        )
      : Promise.resolve([] as PortfolioProject[]),

    loadAllMedia
      ? allRows((from, to) => mediaQuery(ctx, clientId).range(from, to))
      : Promise.resolve([] as Media[]),

    loadContents
      ? allRows((from, to) =>
          ctx.supabase
            .from("contents")
            .select("id,title,content_code,workflow_status")
            .eq("client_id", clientId)
            .is("deleted_at", null)
            .order("id")
            .range(from, to),
        )
      : Promise.resolve(
          [] as {
            id: string;
            title: string;
            content_code: string | null;
          }[],
        ),

    loadPerformances
      ? allRows((from, to) =>
          ctx.supabase
            .from("performances")
            .select(
              "id,content_schedule_id,measured_at,reach,impressions,likes,comments,shares,saves",
            )
            .eq("client_id", clientId)
            .order("measured_at", { ascending: false })
            .order("id")
            .range(from, to),
        )
      : Promise.resolve(
          [] as {
            id: string;
            content_schedule_id: string;
            measured_at: string;
            reach: number | null;
            impressions: number | null;
            likes: number | null;
            comments: number | null;
            shares: number | null;
            saves: number | null;
          }[],
        ),

    ctx.supabase
      .from("client_brand_assets")
      .select(
        "id,client_id,asset_type,storage_path,file_name,mime_type,size_bytes,status,created_at",
      )
      .eq("client_id", clientId)
      .eq("status", "active")
      .order("asset_type")
      .order("created_at", { ascending: false }),
  ]);

  if (profile.error || brief.error || brandAssets.error) {
    console.error("[PORTFOLIO SCHEMA ERROR]", {
      profile: profile.error,
      brief: brief.error,
      brandAssets: brandAssets.error,
    });
    throw new Error("Portfolio schema unavailable");
  }

  const socials = clientBrandSocialAccountsSchema.safeParse(
    profile.data?.social_accounts ?? [],
  );

  if (!socials.success) {
    console.error(
      "Client brand social account data is invalid.",
      socials.error,
    );
    throw new Error("Portfolio social account data unavailable");
  }

  const parsedAssets = (brandAssets.data ?? []).map((asset) =>
    clientBrandAssetSchema.safeParse(asset),
  );

  if (parsedAssets.some((asset) => !asset.success)) {
    console.error("Client brand asset metadata is invalid.");
    throw new Error("Portfolio brand assets unavailable");
  }

  const mediaIds = [
    ...(profile.data?.cover_document_id
      ? [profile.data.cover_document_id]
      : []),
    ...items
      .map((item) => item.document_ids[0])
      .filter((id): id is string => Boolean(id)),
  ];

  const mediaRows = loadAllMedia
    ? media
    : await mediaForIds(ctx, clientId, mediaIds);

  return {
    profile: profile.data
      ? ({ ...profile.data, social_accounts: socials.data } as PortfolioProfile)
      : null,
    brief: brief.data,
    brandAssets: parsedAssets
      .map((asset) => (asset.success ? asset.data : null))
      .filter((asset): asset is ClientBrandAsset => asset !== null),
    items: items as PortfolioItem[],
    projects: projects as PortfolioProject[],
    media: mediaRows as Media[],
    contents,
    performances,
  };
}

export async function loadPortfolioItem(
  ctx: Context,
  clientId: string,
  itemId: string,
) {
  const { data: item, error: itemError } = await ctx.supabase
    .from("client_portfolio_items")
    .select(
      "id,title,description,category,project_id,content_id,completed_on,platform,publication_status,document_ids,featured,sort_order,archived_at",
    )
    .eq("client_id", clientId)
    .eq("id", itemId)
    .maybeSingle();

  if (itemError) {
    console.error("[PORTFOLIO ITEM ERROR]", itemError);
    throw new Error("Portfolio item unavailable");
  }

  if (!item) return null;

  const [projectResult, contentResult, mediaResult] = await Promise.all([
    item.project_id
      ? ctx.supabase
          .from("client_portfolio_projects")
          .select(
            "id,name,description,objective,concept,deliverables,starts_on,ends_on,archived_at",
          )
          .eq("client_id", clientId)
          .eq("id", item.project_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),

    item.content_id
      ? ctx.supabase
          .from("contents")
          .select("id,title,content_code,workflow_status")
          .eq("client_id", clientId)
          .eq("id", item.content_id)
          .is("deleted_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),

    item.document_ids.length
      ? mediaQuery(ctx, clientId).in("id", item.document_ids)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (projectResult.error || contentResult.error || mediaResult.error) {
    console.error("[PORTFOLIO ITEM DETAILS ERROR]", {
      project: projectResult.error,
      content: contentResult.error,
      media: mediaResult.error,
    });
    throw new Error("Portfolio item details unavailable");
  }

  return {
    item: item as PortfolioItem,
    project: projectResult.data as PortfolioProject | null,
    content: contentResult.data,
    media: (mediaResult.data ?? []) as Media[],
  };
}