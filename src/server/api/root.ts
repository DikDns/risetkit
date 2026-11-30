import { advisingRouter } from "@/server/api/routers/advising";
import { authRouter } from "@/server/api/routers/auth";
import { paperRouter } from "@/server/api/routers/paper";
import { referenceRouter } from "@/server/api/routers/reference";
import { researchRouter } from "@/server/api/routers/research";
import { securityRouter } from "@/server/api/routers/security";
import { zoteroRouter } from "@/server/api/routers/zotero";
import { createTRPCRouter } from "@/server/api/trpc";

export const appRouter = createTRPCRouter({
  auth: authRouter,
  research: researchRouter,
  security: securityRouter,
  advising: advisingRouter,
  paper: paperRouter,
  reference: referenceRouter,
  zotero: zoteroRouter,
});
export type AppRouter = typeof appRouter;
