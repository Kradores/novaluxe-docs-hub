import { getMachineById } from "@/app/[locale]/machinery-documents/[id]/actions";
import { getWorkerById } from "@/app/[locale]/worker/[id]/actions";
import { getConstructionSiteById } from "@/app/[locale]/construction-site/[id]/actions";

import { allRoutes, BreadcrumbRouteType } from "./site";

export type BreadcrumbResolver = {
  staticLabel: string;
  href: string;
  dynamic?: {
    getLabel: (id: string) => Promise<string>;
    getHref: (id: string) => string;
  };
};

export const breadcrumbConfig: Record<BreadcrumbRouteType, BreadcrumbResolver> =
  {
    login: {
      staticLabel: "login",
      href: allRoutes.login,
    },

    home: {
      staticLabel: "home",
      href: allRoutes.home,
    },

    companyDocumentTypes: {
      staticLabel: "companyDocumentTypes",
      href: allRoutes.companyDocumentTypes,
    },

    workerDocumentTypes: {
      staticLabel: "workerDocumentTypes",
      href: allRoutes.workerDocumentTypes,
    },

    machineryDocumentTypes: {
      staticLabel: "machineryDocumentTypes",
      href: allRoutes.machineryDocumentTypes,
    },

    companyDocuments: {
      staticLabel: "companyDocuments",
      href: allRoutes.companyDocuments,
    },

    worker: {
      staticLabel: "worker",
      href: allRoutes.worker,
      dynamic: {
        getLabel: async (id) => {
          const worker = await getWorkerById(id);
          return worker.full_name;
        },
        getHref: (id) => [allRoutes.worker, id].filter(Boolean).join("/"),
      },
    },

    machineryDocuments: {
      staticLabel: "machineryDocuments",
      href: allRoutes.machineryDocuments,
      dynamic: {
        getLabel: async (id) => {
          const machine = await getMachineById(id);
          return machine?.name ?? id;
        },
        getHref: (id) => `${allRoutes.machineryDocuments}/${id}`,
      },
    },

    constructionSite: {
      staticLabel: "constructionSite",
      href: allRoutes.constructionSite,
      dynamic: {
        getLabel: async (id) => {
          const site = await getConstructionSiteById(id);
          return site.name;
        },
        getHref: (id) =>
          [allRoutes.constructionSite, id].filter(Boolean).join("/"),
      },
    },

    users: {
      staticLabel: "users",
      href: allRoutes.users,
    },
  };
