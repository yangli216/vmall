import { randomInt } from 'crypto';
import { BusinessError, requireValue } from './errors';
import { fen, yuan } from './pricing';

export interface LotteryPrize {
  name: string;
  points: number;
  weight: number;
}

export interface RechargeTier {
  id: string;
  amount: string;
  bonus_points: number;
  label: string;
}

export const DEFAULT_LOTTERY_PRIZES: LotteryPrize[] = [
  { name: '谢谢参与', points: 0, weight: 30 },
  { name: '5积分', points: 5, weight: 35 },
  { name: '10积分', points: 10, weight: 20 },
  { name: '20积分', points: 20, weight: 10 },
  { name: '50积分', points: 50, weight: 4 },
  { name: '100积分', points: 100, weight: 1 }
];

export const DEFAULT_RECHARGE_TIERS: RechargeTier[] = [
  { id: 't1', amount: '50.00', bonus_points: 50, label: '充50元送50积分' },
  { id: 't2', amount: '100.00', bonus_points: 120, label: '充100元送120积分' },
  { id: 't3', amount: '200.00', bonus_points: 280, label: '充200元送280积分' },
  { id: 't4', amount: '500.00', bonus_points: 800, label: '充500元送800积分' }
];

export function parseLotteryPrizes(raw: string): LotteryPrize[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BusinessError('抽奖奖项格式须为有效JSON');
  }
  requireValue(Array.isArray(parsed) && parsed.length >= 2 && parsed.length <= 8, '抽奖奖项须包含2至8个格子');
  const list: LotteryPrize[] = parsed.map((item: any, idx: number) => {
    requireValue(item && typeof item === 'object', `第${idx + 1}个奖项格式无效`);
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    requireValue(name.length > 0 && name.length <= 16, `第${idx + 1}个奖项名称须为1至16字`);
    const points = Number(item.points);
    requireValue(Number.isSafeInteger(points) && points >= 0 && points <= 10000, `第${idx + 1}个奖项积分须为0至10000整数`);
    const weight = Number(item.weight);
    requireValue(Number.isSafeInteger(weight) && weight >= 0 && weight <= 10000, `第${idx + 1}个奖项权重须为0至10000整数`);
    return { name, points, weight };
  });
  const totalWeight = list.reduce((sum, item) => sum + item.weight, 0);
  requireValue(totalWeight > 0, '抽奖奖项总权重必须大于0');
  return list;
}

export function pickLotteryPrize(prizes: LotteryPrize[]): { index: number; prize: LotteryPrize } {
  const totalWeight = prizes.reduce((sum, item) => sum + item.weight, 0);
  requireValue(totalWeight > 0, '抽奖配置异常，请联系掌柜', 503);
  let cursor = randomInt(0, totalWeight);
  for (let i = 0; i < prizes.length; i++) {
    if (cursor < prizes[i].weight) {
      return { index: i, prize: prizes[i] };
    }
    cursor -= prizes[i].weight;
  }
  return { index: prizes.length - 1, prize: prizes[prizes.length - 1] };
}

export function parseRechargeTiers(raw: string): RechargeTier[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BusinessError('充值档位格式须为有效JSON');
  }
  requireValue(Array.isArray(parsed) && parsed.length >= 1 && parsed.length <= 6, '充值档位须包含1至6个档位');
  const seenIds = new Set<string>();
  return parsed.map((item: any, idx: number) => {
    requireValue(item && typeof item === 'object', `第${idx + 1}个充值档位格式无效`);
    const id = typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(item.id.trim()) ? item.id.trim() : `t${idx + 1}`;
    requireValue(!seenIds.has(id), '充值档位编号不能重复');
    seenIds.add(id);
    const amountFen = fen(item.amount, `第${idx + 1}个档位充值金额`);
    requireValue(amountFen >= 100 && amountFen <= 1000000, `第${idx + 1}个档位充值金额须在1至10000元之间`);
    const bonusPoints = Number(item.bonus_points);
    const maxSafeBonus = Math.floor(amountFen / 5);
    requireValue(Number.isSafeInteger(bonusPoints) && bonusPoints >= 0 && bonusPoints <= 100000, `第${idx + 1}个档位赠送积分须为0至100000整数`);
    requireValue(bonusPoints <= maxSafeBonus, `第${idx + 1}个档位赠送积分过高（折现价值不能超过充值本金，最多${maxSafeBonus}分）`);
    const amountStr = yuan(amountFen);
    const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : `充${Number(amountStr)}元送${bonusPoints}积分`;
    requireValue(label.length <= 32, `第${idx + 1}个档位文案最多32字`);
    return { id, amount: amountStr, bonus_points: bonusPoints, label };
  });
}
