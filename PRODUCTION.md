# W&V — Release candidate (no deployment)

Branch release/production, based on development. Never merge or deploy until approved.

## Environment (Render wv-studio-api)
- Keep auto-deploy off. Generate a new WV_ADMIN_TOKEN (do not reuse a token shown in screenshots).
- WV_CMS_FIRESTORE=1; WV_CMS_PROJECT_ID = a new independent Firebase/Google Cloud project (not wv-studio); WV_CMS_SERVICE_ACCOUNT_JSON = its dedicated Firestore service account. Production documents: wv_cms_production. No automatic import.
- WV_GOOGLE_SERVICE_ACCOUNT_JSON, WV_LEADS_SHEET_ID: independent production inbox sheet with tab Consultas and columns id,fecha,nombre,empresa,email,telefono,tipo,mensaje,estado,responsable,accion,observaciones. Grant the contacts/Drive account access only to intended production files. WV_MEDIA_DRIVE_FOLDER_ID: separate production media folder.
- WV_R2_ENDPOINT, WV_R2_BUCKET, WV_R2_PUBLIC_BASE_URL, WV_R2_ACCESS_KEY_ID, WV_R2_SECRET_ACCESS_KEY: separate production bucket and scoped credentials. Never share a dev key with production.
- WV_PUBLIC_ORIGIN: choose https://wideandvertical.com.ar or https://wvstudio.com.ar; configure custom domain and DNS separately only after approval.
- WV_ALLOW_INDEXING=0 and WV_ALLOW_MARKETING=0 until launch/verification. WV_GA4_MEASUREMENT_ID: production stream, not dev. Meta/Ads/GTM configured separately via production CMS; no optional tags until user consent.

## Content migration (manual approval required)
Export development CMS backup through the authenticated admin. Preserve the original. In a copy, remove info.webMarketing, audit projects/people/media for drafts and permission, migrate media to the production bucket and update referenced URLs, then set environment to production. Restore this reviewed copy via production CMS only after independent storage is configured. No leads are migrated. A production backup does not accept a development environment marker. Public pages can show errors until initialized. Check homepage, languages, portfolio, showreel, media, CMS authentication, and test contact submission against the production sheet before launch. Review test lead removal.

## Launch
Confirm canonical domain, configure other domain as redirect outside the app, verify certificates and Search Console ownership. Enable indexing only after checks; robots.txt and sitemap.xml are host-gated. Admin/API/preview remain noindex. Enable marketing separately after checking IDs, consent, and production events. No changes to live Render or main are part of this branch.
