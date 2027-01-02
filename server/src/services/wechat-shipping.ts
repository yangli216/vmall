import { query } from '../db';
import { BusinessError, requireValue } from '../domain/errors';
import { fen } from '../domain/pricing';

export function shippingSyncEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.WECHAT_OPENAPI_ENABLED === 'true' && env.WECHAT_SHIPPING_SYNC_ENABLED === 'true';
}

export function formatChinaRfc3339(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + 8 * 3600000);
  const iso = shifted.toISOString();
  return `${iso.slice(0, 19)}+08:00`;
}

export interface ShippingUploadParams {
  transactionId: string;
  openid: string;
  logisticsType: 2 | 3 | 4;
  itemDesc: string;
  uploadTime?: string;
}

function sanitizeItemDesc(desc: string): string {
  const cleaned = String(desc || '').replace(/\s+/g, ' ').trim();
  const base = cleaned || '潘小兜手工美食订单';
  return base.length > 120 ? base.slice(0, 117) + '...' : base;
}

export class WechatShipping {
  constructor(private transport: typeof fetch = fetch) {}

  async upload(params: ShippingUploadParams): Promise<{ synced: true }> {
    const transactionId = typeof params.transactionId === 'string' ? params.transactionId.trim() : '';
    const openid = typeof params.openid === 'string' ? params.openid.trim() : '';
    requireValue(transactionId.length > 0 && transactionId.length <= 64, '缺少有效的微信支付交易号');
    requireValue(openid.length > 0 && openid.length <= 64, '缺少有效的付款用户标识');
    requireValue([2, 3, 4].includes(params.logisticsType), '物流发货类型无效');

    const body = {
      order_key: {
        order_number_type: 2,
        transaction_id: transactionId
      },
      logistics_type: params.logisticsType,
      delivery_mode: 1,
      shipping_list: [{ item_desc: sanitizeItemDesc(params.itemDesc) }],
      upload_time: params.uploadTime || formatChinaRfc3339(),
      payer: { openid }
    };

    try {
      const response = await this.transport('http://api.weixin.qq.com/wxa/sec/order/upload_shipping_info', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify(body)
      });
      requireValue(response.ok && Boolean(response.headers.get('x-openapi-seqid')), '微信发货信息接口不可用', 502);
      const data: any = await response.json();
      if (data?.errcode !== 0) {
        console.error('WeChat shipping upload rejected', { errcode: data?.errcode });
        throw new BusinessError('微信发货信息上报未成功，将自动重试', 502);
      }
      return { synced: true };
    } catch (error) {
      if (error instanceof BusinessError) throw error;
      throw new BusinessError('微信发货信息上报超时或失败，将自动重试', 502);
    }
  }
}

export const wechatShipping = new WechatShipping();

export async function markOrderShippingPending(orderIds: number[]): Promise<void> {
  if (!shippingSyncEnabled()) return;
  const ids = orderIds.filter(id => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) return;
  await query(
    `UPDATE t_order SET shipping_sync_state='PENDING', shipping_sync_error=''
     WHERE id IN (${ids.map(() => '?').join(',')})
       AND payment_state='PAID' AND transaction_id IS NOT NULL AND pay_amount > 0
       AND shipping_sync_state='NONE'`,
    ids
  );
}

export async function syncOrderShipping(orderId: number, client: WechatShipping = wechatShipping): Promise<void> {
  if (!shippingSyncEnabled()) return;
  const rows: any = await query(
    `SELECT o.id, o.delivery_type, o.payment_state, o.transaction_id, o.pay_amount, o.shipping_sync_state, u.openid
     FROM t_order o JOIN t_user u ON u.id = o.user_id WHERE o.id = ? LIMIT 1`,
    [orderId]
  );
  if (!rows.length) return;
  const order = rows[0];
  if (order.shipping_sync_state === 'SYNCED') return;
  if (order.payment_state !== 'PAID' || !order.transaction_id || fen(order.pay_amount) <= 0) {
    await query("UPDATE t_order SET shipping_sync_state='SKIPPED', shipping_sync_error='' WHERE id=?", [orderId]);
    return;
  }

  const items: any = await query('SELECT product_title, quantity FROM t_order_item WHERE order_id = ? ORDER BY id', [orderId]);
  const itemDesc = items.map((i: any) => `${i.product_title}×${i.quantity}`).join('、');
  const logisticsType: 2 | 4 = order.delivery_type === 2 ? 4 : 2;

  try {
    await client.upload({
      transactionId: order.transaction_id,
      openid: order.openid,
      logisticsType,
      itemDesc
    });
    await query(
      "UPDATE t_order SET shipping_sync_state='SYNCED', shipping_sync_error='', shipping_synced_at=NOW() WHERE id=?",
      [orderId]
    );
  } catch (err: any) {
    console.error('Shipping sync failed', { orderId, code: err?.code || err?.name });
    await query(
      "UPDATE t_order SET shipping_sync_state='PENDING', shipping_sync_error='发货信息待重试同步' WHERE id=? AND shipping_sync_state!='SYNCED'",
      [orderId]
    );
  }
}

let shippingCursor = 0;
export async function reconcilePendingShippings(client: WechatShipping = wechatShipping): Promise<void> {
  if (!shippingSyncEnabled()) return;
  let rows: any = await query(
    "SELECT id FROM t_order WHERE shipping_sync_state='PENDING' AND payment_state='PAID' AND transaction_id IS NOT NULL AND id>? ORDER BY id LIMIT 20",
    [shippingCursor]
  );
  if (!rows.length && shippingCursor > 0) {
    rows = await query(
      "SELECT id FROM t_order WHERE shipping_sync_state='PENDING' AND payment_state='PAID' AND transaction_id IS NOT NULL ORDER BY id LIMIT 20"
    );
  }
  for (const row of rows) {
    shippingCursor = row.id;
    await syncOrderShipping(row.id, client);
  }
}
