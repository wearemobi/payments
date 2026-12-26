# M.O.B.I.™ Payments Satellite (`pay.mobiware.app`)

Terminal satélite transversal de Pagos y Caja conforme a [`ADR-008`](../wiki/productos/facturacion-electronica/specs/adr/ADR-008-item-order-master-and-payments-satellite.md) y [`SPEC-WPAY1`](../wiki/productos/facturacion-electronica/specs/payments/SPEC-WPAY1.md).

## Estructura
- `apps/pay`: Satélite Cloudflare Worker / Vite SPA desplegado en `pay.mobiware.app`.
- Paquetes compartidos del SDK: `@wearemobi/ui`, `@wearemobi/satellite`, `@wearemobi/api`, `@wearemobi/money` y `@wearemobi/pay` (GitHub Packages).

## Despliegue

`apps/pay` se publica como **Worker con Static Assets** (`wrangler deploy`). El
`wrangler.jsonc` declara `routes[].custom_domain: true`, de modo que el deploy crea
el registro DNS proxied de `pay.mobiware.app` automáticamente.

```bash
pnpm --filter @payments/pay run build
pnpm deploy:pay        # build + wrangler deploy

# Verificación
curl -I https://pay.mobiware.app
npx wrangler deployments list --name ware-pay
```

> No usar `wrangler pages deploy`: el proyecto no es Pages y los dominios
> personalizados de Pages no son declarativos vía `wrangler.jsonc`.
