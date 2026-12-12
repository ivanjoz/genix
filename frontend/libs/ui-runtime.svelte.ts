import { notifyFailure, setLoadingDetail } from '@genix/ui/notify';
import { browser } from "$app/env";
import { Env } from '#core/env.ts';
import { fetchEvent, tr, Core } from '#core/store.svelte.ts';
import { addProcess, updateProcess } from '#core/notifications.svelte.ts';
import { createUiRuntime } from '@genix/ui';
import {
  GetHandler as ReusableGetHandler,
  type GetHandlerRecord,
} from '@genix/ui/http';
import { formatN } from '#libs/helpers.ts';
import type { IUser } from '#core/types/common.ts';

let progressTimeStart = 0
let progressBytes = 0

export const setFetchProgress = (bytesLen: number) => {
  const nowTime = Date.now()
  if(!progressBytes){
    progressTimeStart = nowTime
  }

  progressBytes += bytesLen

  let mbps = 0
  const kb = progressBytes/1000
  const elapsed = nowTime - progressTimeStart

  if(elapsed > 50){
    mbps = kb / elapsed
  }

  let msg = `Descargando... ${formatN(kb)} kb`
  if(mbps){
    if(mbps > 10){ mbps = 10 }
    msg += ` (${formatN(mbps,2)} MB/s)`
  }

  // No-op unless a loading overlay is shown.
  setLoadingDetail(msg)
}

export const isPublicFrontendRoute = (routeValue?: string | null): boolean => {
  const normalizedRoute = String(routeValue || "").trim()
  // Use the exact-or-trailing-slash form so the public storefront (/webpage-app, /webpage-app/*)
  // is public WITHOUT also matching the authed admin builder route (/webpage-builder).
  // template-preview es el render sin chrome que consume el agente headless: ya está exento del
  // login en +layout.svelte, así que también queda fuera del acceso "Páginas Web" que cubre
  // el resto de /webpage-builder.
  return normalizedRoute === '/' || normalizedRoute === '/welcome'
    || normalizedRoute === '/webpage-builder/template-preview'
    || normalizedRoute === '/webpage-app' || normalizedRoute.startsWith('/webpage-app/')
}

// Single configuration entry for @genix/ui: every host parameter — routing, tenant,
// translation, telemetry, notifications and session policy — is set right here.
export const genixUiRuntime = createUiRuntime<IUser>({
  applicationName: 'Genix',
  defaultLanguage: Core.languaje,
  translate: tr,
  makeCdnRoute: Env.makeCDNRoute,
  makeRoute: Env.makeRoute,
  getCompanyID: Env.getCompanyID,
  getEnvironment: () => Env.enviroment || 'main',
  getWorkerUrl: () => Env.serviceWorker,
  getPathname: Env.getPathname,
  navigate: Env.navigate,
  security: {
    storageNamespace: Env.appId,
    // Public storefront routes return home; authenticated admin routes return to the welcome page.
    onLogout: () => {
      Env.navigate(isPublicFrontendRoute(Env.getPathname()) ? "/" : "/welcome")
    },
    messages: {
      sessionExpired: 'La sesión ha expirado, vuelva a iniciar sesión.',
      sessionExpiresIn: (minutes) => `La sesión expirará en ${minutes} minutos`,
    },
    isPublicRoute: isPublicFrontendRoute,
    autoStartRefreshCheck: true,
    // resolveRouteAccessEntries is registered by the authenticated app (routes/+layout.svelte)
    // so the public storefront bundle never embeds the backend access catalog.
  },
  onUnauthorized: () => {
    security.clearSession();
    if (browser) {
      document.dispatchEvent(new Event('userLogout'));
    }
    notifyFailure('La sesión ha expirado, vuelva a iniciar sesión.');
  },
  startRequest: (route) => {
    if (!browser) { return 0; }
    const requestId = fetchEvent(0, 0) as number;
    if (requestId > 0) {
      fetchEvent(requestId, { url: route });
    }
    return requestId;
  },
  finishRequest: (requestId) => fetchEvent(requestId, 0),
  reportFetch: fetchEvent,
  reportProgress: setFetchProgress,
  verifyRouteMemoryState: () => Env.DELTA_CACHE_VERIFY_ROUTE_MEMORY,
  addProcess,
  updateProcess,
})

// Session and access control for the whole app.
export const security = genixUiRuntime.security

export const {
  buildHeaders,
  GET,
  GETWithGroupCache,
  GETFrameFiles,
  GETFrameFilesCached,
  POST,
  PUT,
  POST_XMLHR,
} = genixUiRuntime.http

// Pairs with the silentError option: turns a rejected raw response into the readable message.
export { extractError } from '@genix/ui/http'

export const {
  fileToImage,
  bitmapToImage,
} = genixUiRuntime.imageConverter

// Genix services keep a zero-argument base class while the package receives host policy explicitly.
export class GetHandler<T extends GetHandlerRecord = any> extends ReusableGetHandler<T> {
  // hasFetched flips once the first server sync ends (answered or failed), from fetch() or from a
  // page calling readCache() + syncChanges() itself. Until then the lists are empty because nothing
  // arrived yet, not because there is nothing: a page waits for it before drawing counters or
  // "no records".
  hasFetched = $state(false)
  get isFirstLoading(): boolean { return !this.hasFetched }

  constructor() {
    super(genixUiRuntime.getHandlerRuntime)
  }

  async syncChanges(): Promise<boolean> {
    try {
      return await super.syncChanges()
    } finally {
      this.hasFetched = true
    }
  }

  async fetch(): Promise<void> {
    try {
      await super.fetch()
    } finally {
      this.hasFetched = true
    }
  }
}
