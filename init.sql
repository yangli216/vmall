-- ====================================================================
-- 杭州临安潘小兜食品小作坊 · 潘小兜老卤 数据库全量初始化脚本
-- 许可证号：JY13301850326102 (含网络经营)
-- 实体工坊：浙江省杭州市临安区锦城街道临天八弄36号
-- 数据库：MySQL 8.0 / 字符集：utf8mb4
-- 说明：仅用于空库初始化（包含 DROP TABLE），执行前请先选中目标库（如 pandou_db）。
-- ====================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ----------------------------
-- 1. 系统运营参数配置表
-- ----------------------------
DROP TABLE IF EXISTS `t_system_config`;
CREATE TABLE `t_system_config` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `config_key` VARCHAR(50) NOT NULL UNIQUE COMMENT '配置键名',
  `config_value` VARCHAR(1024) NOT NULL COMMENT '配置值',
  `remark` VARCHAR(100) COMMENT '参数说明',
  `update_time` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='系统运营参数配置表';

INSERT INTO `t_system_config` (`config_key`, `config_value`, `remark`) VALUES
('MEMBER_ENTRY_MODE', 'FREE', '入会门槛模式：FREE(注册即会员) / CONSUME(满额晋级) / MANUAL(手动)'),
('MEMBER_ENTRY_THRESHOLD', '68.00', '满额晋级会员消费金额门槛(元)'),
('REGISTER_BONUS_POINTS', '20', '新客注册/授权手机号成为会员赠送普通积分数量'),
('SIGNIN_REWARD_POINTS', '10', '每日签到赠送普通积分数量'),
('RED_PACKET_MAX_DEDUCT_RATIO', '1.00', '红包积分单笔订单最高抵扣货款比例(0.00~1.00，默认1.00全额抵扣)'),
('COMMISSION_RATE', '0.03', '新会员消费实付款给推荐人的返佣比例(默认3%)'),
('LOTTERY_ENABLED', '1', '每月抽奖活动开关：1开启，0关闭'),
('RECHARGE_ENABLED', '0', '会员储值充值开关：1开启，0关闭（需具备预付卡资质后开启）'),
('LOTTERY_PRIZES', '[{"name":"谢谢参与","points":0,"weight":30},{"name":"5积分","points":5,"weight":35},{"name":"10积分","points":10,"weight":20},{"name":"20积分","points":20,"weight":10},{"name":"50积分","points":50,"weight":4},{"name":"100积分","points":100,"weight":1}]', '每月抽奖奖项与权重配置JSON'),
('RECHARGE_TIERS', '[{"id":"t1","amount":"50.00","bonus_points":50,"label":"充50元送50积分"},{"id":"t2","amount":"100.00","bonus_points":120,"label":"充100元送120积分"},{"id":"t3","amount":"200.00","bonus_points":280,"label":"充200元送280积分"},{"id":"t4","amount":"500.00","bonus_points":800,"label":"充500元送800积分"}]', '固定充值档位配置JSON'),
('DELIVERY_BASE_FEE', '3.00', '作坊本地配送基础费用(元)'),
('DELIVERY_FREE_THRESHOLD', '38.00', '同城配送满额包邮免配送费门槛(元)'),
('DELIVERY_AREAS', '', '可自送小区白名单，逗号分隔；未配置时仅支持自提'),
('WORKSHOP_ADDRESS', '浙江省杭州市临安区锦城街道临天八弄36号', '潘小兜实体工坊自提发货地址'),
('DELIVERY_PERSON_NAME', '潘坚 (潘师傅)', '默认自配送负责人姓名'),
('DELIVERY_PERSON_PHONE', '13735518290', '默认自配送负责人电话'),
('WORKSHOP_ANNOUNCEMENT', '今日傍晚 16:30 准时出锅，临天八弄现捞保温直达', '作坊主页顶部出炉与营业公告'),
('BATCH_SCHEDULE_TIME', '16:30', '每日出锅截单时段(如16:30)'),
('BATCH_CUTOFF_TIME', '16:00', '预约批次截单时间'),
('BOOKING_DAYS', '1', '可预约未来天数'),
('BATCH_MAX_ORDERS', '0', '每批接单上限，0不限；未付款占名额，已备好或发出不释放'),
('SHOP_OPEN', '1', '1营业0休息'),
('ORDER_EXPIRE_MINUTES', '15', '未付款订单有效分钟');

-- ----------------------------
-- 2. 商品分类表
-- ----------------------------
DROP TABLE IF EXISTS `t_product_category`;
CREATE TABLE `t_product_category` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(50) NOT NULL COMMENT '分类名称',
  `sort_order` INT NOT NULL DEFAULT 0 COMMENT '排序权重(越大越靠前)',
  `is_deleted` TINYINT NOT NULL DEFAULT 0 COMMENT '软删除标记：0正常，1已删除',
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_active_sort` (`is_deleted`, `sort_order`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='卤味商品分类表';

INSERT INTO `t_product_category` (`id`, `name`, `sort_order`) VALUES
(1, '招牌必吃', 50),
(2, '秘制酱牛肉', 40),
(3, '麻辣鸭副件', 30),
(4, '爽脆下酒菜', 20),
(5, '手工饮品', 10);

-- ----------------------------
-- 3. 卤味商品主表
-- ----------------------------
DROP TABLE IF EXISTS `t_product`;
CREATE TABLE `t_product` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `title` VARCHAR(100) NOT NULL COMMENT '菜品名称',
  `cover_img` VARCHAR(500) NOT NULL COMMENT '实拍图链接',
  `category_id` INT DEFAULT 1 COMMENT '分类ID',
  `category_name` VARCHAR(50) DEFAULT '招牌必吃' COMMENT '分类名称',
  `intro` VARCHAR(255) COMMENT '匠心描述',
  `badge` VARCHAR(30) DEFAULT '传统柴火' COMMENT '角标',
  `specification` VARCHAR(100) NOT NULL DEFAULT '' COMMENT '规格说明',
  `storage_note` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '保存与食用提示',
  `origin_price` DECIMAL(10,2) NOT NULL COMMENT '原价/非会员价(元)',
  `member_price` DECIMAL(10,2) NOT NULL COMMENT '会员专享价(元)',
  `status` TINYINT(1) DEFAULT 1 COMMENT '状态：1在售中，0已沽清售罄',
  `stock_qty` INT DEFAULT 0 COMMENT '未开始预约批次的默认可售份数',
  `sort_order` INT DEFAULT 0 COMMENT '排序权重',
  `is_deleted` TINYINT NOT NULL DEFAULT 0 COMMENT '软删除标记：0正常，1已删除',
  `create_time` DATETIME DEFAULT CURRENT_TIMESTAMP,
  `update_time` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='卤味商品主表';

INSERT INTO `t_product` (`title`, `cover_img`, `category_id`, `category_name`, `intro`, `badge`, `origin_price`, `member_price`, `status`, `stock_qty`, `sort_order`) VALUES
('古法五香酱卤牛肉 (半斤装)', '', 1, '招牌必吃', '老卤慢煨6小时，肉香紧实纹理清晰，切片直接下酒', '传统柴火', 48.00, 42.00, 1, 20, 100),
('秘制甜辣鸭翅中 (8只份装)', '', 1, '招牌必吃', '微甜带辣，外皮胶质浓郁连骨头都有味，现捞出锅', '今日现出', 30.00, 26.80, 1, 20, 95),
('招牌陈皮酱香牛腱子 (半斤装)', '', 2, '秘制酱牛肉', '精选牛腱芯，肉筋花纹清晰如大理石，陈皮提鲜回甘', '金牌牛腱', 52.00, 45.80, 1, 20, 90),
('慢煨软糯酱牛筋 (四两装)', '', 2, '秘制酱牛肉', '晶莹剔透，满满胶原蛋白，软烂弹牙入口即化', '老卤胶质', 46.00, 40.00, 1, 20, 85),
('香辣老卤鸭锁骨 (5大块)', '', 3, '麻辣鸭副件', '肉质酥软入骨，浓香微麻，追剧下酒停不下来', '下酒神品', 22.00, 19.00, 1, 20, 80),
('绝味香卤鸭掌 (8只装)', '', 3, '麻辣鸭副件', '皮脆筋道，鲜香微辣，嚼劲十足越啃越香', '经典回购', 25.00, 22.00, 1, 20, 75),
('爽口双拼素菜 (卤藕片+海带结)', '', 4, '爽脆下酒菜', '现捞红油凉拌，爽口解腻佐餐必备，香脆开胃', '现拌素味', 12.00, 10.50, 1, 20, 70),
('临安香卤高山笋尖 (特制份装)', '', 4, '爽脆下酒菜', '采自临安天目山优质高山鲜笋，鲜嫩无渣吸饱卤汁', '山野鲜捞', 15.00, 13.00, 1, 20, 65);

-- ----------------------------
-- 4. 商品实拍图上传记录表
-- ----------------------------
DROP TABLE IF EXISTS `t_product_image`;
CREATE TABLE `t_product_image` (
  `id` BIGINT PRIMARY KEY AUTO_INCREMENT,
  `operator_id` BIGINT NOT NULL,
  `request_id` VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_hash` CHAR(64) CHARACTER SET ascii NOT NULL,
  `object_key` VARCHAR(100) CHARACTER SET ascii NOT NULL,
  `file_id` VARCHAR(500) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `state` VARCHAR(12) NOT NULL DEFAULT 'PENDING',
  `byte_size` INT NOT NULL DEFAULT 0,
  `width` INT NOT NULL DEFAULT 0,
  `height` INT NOT NULL DEFAULT 0,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_operator_request` (`operator_id`, `request_id`),
  UNIQUE KEY `uk_file` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品实拍图上传记录表';

-- ----------------------------
-- 5. 用户与会员账户表
-- ----------------------------
DROP TABLE IF EXISTS `t_user`;
CREATE TABLE `t_user` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `openid` VARCHAR(64) NOT NULL UNIQUE COMMENT '微信用户OpenID(云托管免鉴权注入)',
  `phone` VARCHAR(20) DEFAULT '' COMMENT '用户手机号',
  `bound_phone` VARCHAR(20) GENERATED ALWAYS AS (NULLIF(`phone`, '')) STORED COMMENT '非空手机号唯一键辅助列',
  `nickname` VARCHAR(50) DEFAULT '临安食客' COMMENT '微信昵称',
  `avatar_url` VARCHAR(500) DEFAULT '' COMMENT '头像URL',
  `is_member` TINYINT(1) DEFAULT 0 COMMENT '会员身份：0非会员，1尊享会员',
  `is_admin` TINYINT(1) DEFAULT 0 COMMENT '是否作坊掌柜管理员：1是，0否',
  `member_card_no` VARCHAR(32) DEFAULT '' COMMENT '会员卡编号如PXD-8801',
  `member_opt_out` TINYINT NOT NULL DEFAULT 0 COMMENT '用户主动退出会员标记',
  `member_source` VARCHAR(16) NOT NULL DEFAULT 'MANUAL' COMMENT '入会来源',
  `register_bonus_granted` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否已发放注册送积分奖励',
  `referrer_id` BIGINT NULL COMMENT '上级推荐人ID(所属会员)',
  `referrer_bound_time` DATETIME NULL COMMENT '推荐关系绑定时间',
  `invite_code` VARCHAR(32) NOT NULL UNIQUE COMMENT '专属邀请码(用于裂变新会员)',
  `normal_points` INT DEFAULT 0 COMMENT '普通积分余额(1元=1分，满100减5元)',
  `normal_points_debt` INT NOT NULL DEFAULT 0 COMMENT '售后退款产生的普通积分欠扣额',
  `red_packet_points` DECIMAL(10,2) DEFAULT 0.00 COMMENT '红包积分钱包(1分=1元直冲抵扣，来自推荐返利)',
  `red_packet_debt` DECIMAL(10,2) NOT NULL DEFAULT 0.00 COMMENT '售后退款产生的红包积分欠扣额',
  `forfeited_red_rewards` DECIMAL(10,2) NOT NULL DEFAULT 0.00 COMMENT '退会时已作废的红包奖励总额',
  `wallet_balance` DECIMAL(10,2) NOT NULL DEFAULT 0.00 COMMENT '充值储值余额(元)',
  `total_consume_amount` DECIMAL(10,2) DEFAULT 0.00 COMMENT '累计消费实付金额',
  `create_time` DATETIME DEFAULT CURRENT_TIMESTAMP,
  `update_time` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_bound_phone` (`bound_phone`),
  INDEX `idx_phone` (`phone`),
  INDEX `idx_referrer` (`referrer_id`),
  INDEX `idx_invite_code` (`invite_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户与会员账户表';

-- ----------------------------
-- 6. 订单主表
-- ----------------------------
DROP TABLE IF EXISTS `t_order`;
CREATE TABLE `t_order` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `order_sn` VARCHAR(32) NOT NULL UNIQUE COMMENT '订单号如PXD20261116001',
  `user_id` BIGINT NOT NULL COMMENT '下单用户ID',
  `delivery_type` TINYINT NOT NULL COMMENT '履约方式：1作坊自送，2到店自提',
  `delivery_address` VARCHAR(255) DEFAULT '' COMMENT '收货地址(自送模式下)',
  `receiver_name` VARCHAR(50) DEFAULT '' COMMENT '收货人姓名',
  `receiver_phone` VARCHAR(20) DEFAULT '' COMMENT '收货人联系电话',
  `pickup_code` VARCHAR(10) DEFAULT '' COMMENT '4位数提货码(自提模式下，如6802)',
  `expect_time_slot` VARCHAR(50) DEFAULT '今日 16:30 傍晚批次' COMMENT '预约出炉送达时段',
  `order_remark` VARCHAR(255) DEFAULT '' COMMENT '口味备注(如微辣/少卤/多葱)',

  -- 金额明细
  `goods_total_amount` DECIMAL(10,2) NOT NULL COMMENT '商品原价总金额',
  `member_discount_amount` DECIMAL(10,2) DEFAULT 0.00 COMMENT '逐商品会员价优惠减免金额',
  `normal_points_deduct` DECIMAL(10,2) DEFAULT 0.00 COMMENT '普通积分满减抵扣金额',
  `used_normal_points` INT DEFAULT 0 COMMENT '消耗的普通积分点数',
  `red_packet_deduct` DECIMAL(10,2) DEFAULT 0.00 COMMENT '红包积分直接冲抵现金金额',
  `used_red_packet_points` DECIMAL(10,2) DEFAULT 0.00 COMMENT '消耗的红包积分点数',
  `wallet_deduct` DECIMAL(10,2) NOT NULL DEFAULT 0.00 COMMENT '储值余额抵扣金额',
  `used_wallet_amount` DECIMAL(10,2) NOT NULL DEFAULT 0.00 COMMENT '消耗的储值余额',
  `delivery_fee` DECIMAL(10,2) DEFAULT 0.00 COMMENT '作坊自送补贴运费',
  `pay_amount` DECIMAL(10,2) NOT NULL COMMENT '微信真实支付扣款金额',
  `paid_goods_amount` DECIMAL(10,2) NOT NULL DEFAULT 0.00 COMMENT '有效现金货款(用于积分与返佣核算)',
  `payer_paid_amount` DECIMAL(10,2) NULL COMMENT '微信支付回调确认的用户实付金额',
  `payer_refund_amount` DECIMAL(10,2) NULL COMMENT '微信退款回调确认的实退金额',
  `earned_normal_points` INT NOT NULL DEFAULT 0 COMMENT '本单已发放普通积分',

  -- 状态机与履约
  `order_status` TINYINT NOT NULL DEFAULT 10 COMMENT '10:待付款, 20:已付款待备餐, 25:已备好待取/待发, 30:自送中, 40:已完成, 50:已退款, 60:已取消, 70:退款中',
  `payment_state` VARCHAR(20) NOT NULL DEFAULT 'LEGACY' COMMENT '支付状态机：UNPAID/PAID/REFUNDING/REFUNDED/LEGACY',
  `transaction_id` VARCHAR(64) NULL COMMENT '微信支付交易号',
  `prepay_id` VARCHAR(128) NULL COMMENT '微信预支付会话ID',
  `request_id` VARCHAR(64) NULL COMMENT '幂等请求ID',
  `request_hash` CHAR(64) NULL COMMENT '幂等请求摘要',
  `batch_date` DATE NULL COMMENT '预约批次日期',
  `batch_time` VARCHAR(5) NULL COMMENT '预约批次时段(HH:mm)',
  `expires_at` DATETIME NULL COMMENT '待付款超时关闭时间',
  `stock_reserved` TINYINT NOT NULL DEFAULT 0 COMMENT '是否已占用批次库存',
  `capacity_reserved` TINYINT NOT NULL DEFAULT 0 COMMENT '是否已占用批次接单名额',
  `benefits_released` TINYINT NOT NULL DEFAULT 0 COMMENT '取消/退款后是否已释放权益',
  `commission_rate` DECIMAL(4,2) NOT NULL DEFAULT 0.03 COMMENT '下单时快照返佣比例',
  `referrer_id` BIGINT NULL COMMENT '下单时快照推荐人ID',
  `delivery_person_name` VARCHAR(50) DEFAULT '潘坚' COMMENT '自送人姓名',
  `delivery_person_phone` VARCHAR(20) DEFAULT '' COMMENT '发车时快照自送人电话',
  `pay_time` DATETIME NULL COMMENT '微信支付完成时间',
  `dispatched_time` DATETIME NULL COMMENT '发车/备好时间',
  `completed_time` DATETIME NULL COMMENT '完成时间',
  `completed_by` BIGINT NULL COMMENT '核销完成操作人ID',
  `completion_source` VARCHAR(20) NOT NULL DEFAULT '' COMMENT '完成来源',
  `completion_note` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '完成备注',
  `closed_time` DATETIME NULL COMMENT '取消或退款关闭时间',
  `refund_sn` VARCHAR(64) NULL COMMENT '商户退款单号',
  `refund_error` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '退款失败原因',
  `refund_origin_status` INT NULL COMMENT '发起退款前的订单状态',
  `refund_reason` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '退款原因',
  `shipping_sync_state` VARCHAR(16) NOT NULL DEFAULT 'NONE' COMMENT '微信发货上报状态：NONE未触发/PENDING待上报/SYNCED已上报/SKIPPED无需上报',
  `shipping_sync_error` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '发货上报最近错误提示',
  `shipping_synced_at` DATETIME NULL COMMENT '微信发货上报成功时间',
  `create_time` DATETIME DEFAULT CURRENT_TIMESTAMP,
  `update_time` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  UNIQUE KEY `uk_user_request` (`user_id`, `request_id`),
  UNIQUE KEY `uk_transaction` (`transaction_id`),
  UNIQUE KEY `uk_refund` (`refund_sn`),
  INDEX `idx_user` (`user_id`),
  INDEX `idx_status` (`order_status`),
  INDEX `idx_batch` (`batch_date`, `batch_time`, `delivery_type`, `order_status`),
  INDEX `idx_expiry` (`order_status`, `expires_at`),
  INDEX `idx_payment_booked` (`pay_time`, `payment_state`),
  INDEX `idx_refund_booked` (`closed_time`, `payment_state`),
  INDEX `idx_shipping_sync` (`shipping_sync_state`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单主表';

-- ----------------------------
-- 7. 订单商品明细表
-- ----------------------------
DROP TABLE IF EXISTS `t_order_item`;
CREATE TABLE `t_order_item` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `order_id` BIGINT NOT NULL,
  `product_id` BIGINT NOT NULL,
  `product_title` VARCHAR(100) NOT NULL,
  `product_img` VARCHAR(500) NOT NULL,
  `price` DECIMAL(10,2) NOT NULL COMMENT '成交单价(折后或原价)',
  `quantity` INT NOT NULL DEFAULT 1 COMMENT '购买份数',
  `subtotal` DECIMAL(10,2) NOT NULL,
  `create_time` DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_order` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单商品明细表';

-- ----------------------------
-- 8. 批次商品库存表
-- ----------------------------
DROP TABLE IF EXISTS `t_batch_stock`;
CREATE TABLE `t_batch_stock` (
  `batch_date` DATE NOT NULL,
  `batch_time` VARCHAR(5) NOT NULL,
  `product_id` BIGINT NOT NULL,
  `available_qty` INT NOT NULL,
  PRIMARY KEY (`batch_date`, `batch_time`, `product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='预约批次商品库存表';

-- ----------------------------
-- 9. 批次接单上限占用表
-- ----------------------------
DROP TABLE IF EXISTS `t_batch_capacity`;
CREATE TABLE `t_batch_capacity` (
  `batch_date` DATE NOT NULL,
  `batch_time` VARCHAR(5) NOT NULL,
  `reserved_orders` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`batch_date`, `batch_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='预约批次接单名额占用表';

-- ----------------------------
-- 10. 推荐佣金结算流水表
-- ----------------------------
DROP TABLE IF EXISTS `t_commission_flow`;
CREATE TABLE `t_commission_flow` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `referrer_user_id` BIGINT NOT NULL COMMENT '获得佣金的推荐人ID',
  `buyer_user_id` BIGINT NOT NULL COMMENT '实际下单消费的新会员ID',
  `order_id` BIGINT NOT NULL COMMENT '关联订单ID',
  `order_cash_base` DECIMAL(10,2) NOT NULL COMMENT '参与计佣的真实现金基数(实付微信金额-运费)',
  `commission_rate` DECIMAL(4,2) NOT NULL DEFAULT 0.03 COMMENT '执行返佣比例(如0.03)',
  `reward_red_points` DECIMAL(10,2) NOT NULL COMMENT '折算获得的红包积分点数',
  `status` TINYINT DEFAULT 1 COMMENT '1:正常到账, 2:订单退款已扣回冲正',
  `create_time` DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_referrer` (`referrer_user_id`),
  INDEX `idx_order` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='推荐返利红包流水表';

-- ----------------------------
-- 11. 用户资产账本流水表
-- ----------------------------
DROP TABLE IF EXISTS `t_account_flow`;
CREATE TABLE `t_account_flow` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `user_id` BIGINT NOT NULL,
  `order_id` BIGINT NULL,
  `account_type` VARCHAR(20) NOT NULL COMMENT 'NORMAL_POINT / RED_PACKET / WALLET',
  `event_type` VARCHAR(32) NOT NULL COMMENT '变动事件类型',
  `amount` DECIMAL(12,2) NOT NULL,
  `before_val` DECIMAL(12,2) NOT NULL,
  `after_val` DECIMAL(12,2) NOT NULL,
  `reason` VARCHAR(255) NOT NULL,
  `operator_id` BIGINT NULL,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_user` (`user_id`, `id`),
  INDEX `idx_order` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户资产账本流水表';

-- ----------------------------
-- 12. 掌柜人工积分/红包调整审计日志表
-- ----------------------------
DROP TABLE IF EXISTS `t_point_adjust_log`;
CREATE TABLE `t_point_adjust_log` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `user_id` BIGINT NOT NULL COMMENT '被调整的会员ID',
  `adjust_type` VARCHAR(20) NOT NULL COMMENT '调整类型：NORMAL_POINT(普通积分) / RED_PACKET(红包积分)',
  `amount` DECIMAL(10,2) NOT NULL COMMENT '变动数值(正数为赠送加分，负数为扣减)',
  `before_val` DECIMAL(10,2) NOT NULL COMMENT '变动前数值',
  `after_val` DECIMAL(10,2) NOT NULL COMMENT '变动后数值',
  `operator_name` VARCHAR(50) DEFAULT '掌柜潘师傅' COMMENT '操作人',
  `reason` VARCHAR(255) NOT NULL COMMENT '调整原因备注',
  `create_time` DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='掌柜人工积分红包调整审计日志表';

-- ----------------------------
-- 13. 每日签到记录表
-- ----------------------------
DROP TABLE IF EXISTS `t_user_sign_in`;
CREATE TABLE `t_user_sign_in` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `user_id` BIGINT NOT NULL,
  `sign_date` DATE NOT NULL,
  `points_reward` INT NOT NULL DEFAULT 10,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_user_sign_date` (`user_id`, `sign_date`),
  INDEX `idx_user_date` (`user_id`, `sign_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='会员每日签到记录表';

-- ----------------------------
-- 14. 每月抽奖记录表
-- ----------------------------
DROP TABLE IF EXISTS `t_monthly_lottery`;
CREATE TABLE `t_monthly_lottery` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `user_id` BIGINT NOT NULL,
  `draw_month` CHAR(7) NOT NULL COMMENT '抽奖月份 YYYY-MM',
  `prize_index` INT NOT NULL,
  `prize_label` VARCHAR(50) NOT NULL,
  `points_reward` INT NOT NULL DEFAULT 0,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_user_month` (`user_id`, `draw_month`),
  INDEX `idx_user_month` (`user_id`, `draw_month`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='会员每月抽奖记录表';

-- ----------------------------
-- 15. 储值充值订单表
-- ----------------------------
DROP TABLE IF EXISTS `t_recharge_order`;
CREATE TABLE `t_recharge_order` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `recharge_sn` VARCHAR(32) NOT NULL UNIQUE,
  `user_id` BIGINT NOT NULL,
  `tier_id` VARCHAR(32) NOT NULL,
  `tier_label` VARCHAR(100) NOT NULL,
  `pay_amount` DECIMAL(10,2) NOT NULL,
  `bonus_points` INT NOT NULL DEFAULT 0,
  `payment_state` VARCHAR(20) NOT NULL DEFAULT 'UNPAID',
  `prepay_id` VARCHAR(128) NULL,
  `transaction_id` VARCHAR(64) NULL UNIQUE,
  `payer_paid_amount` DECIMAL(10,2) NULL,
  `pay_time` DATETIME NULL,
  `expires_at` DATETIME NULL,
  `request_id` VARCHAR(64) NOT NULL,
  `request_hash` CHAR(64) NOT NULL,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_user_recharge_req` (`user_id`, `request_id`),
  INDEX `idx_recharge_user` (`user_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='会员固定档位储值订单表';

-- ----------------------------
-- 16. 售后工单表
-- ----------------------------
DROP TABLE IF EXISTS `t_support_ticket`;
CREATE TABLE `t_support_ticket` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `order_id` BIGINT NOT NULL,
  `user_id` BIGINT NOT NULL,
  `request_id` VARCHAR(64) NOT NULL,
  `request_hash` CHAR(64) NOT NULL,
  `category` VARCHAR(20) NOT NULL,
  `description` VARCHAR(1000) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  `resolution` VARCHAR(1000) NOT NULL DEFAULT '',
  `operator_id` BIGINT NULL,
  `active_order_id` BIGINT GENERATED ALWAYS AS (CASE WHEN `status` IN ('OPEN', 'PROCESSING') THEN `order_id` ELSE NULL END) STORED,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_request` (`user_id`, `request_id`),
  UNIQUE KEY `uk_active_order` (`active_order_id`),
  INDEX `idx_user` (`user_id`, `id`),
  INDEX `idx_status` (`status`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单售后工单表';

-- ----------------------------
-- 17. 隐私与注销申请表
-- ----------------------------
DROP TABLE IF EXISTS `t_privacy_request`;
CREATE TABLE `t_privacy_request` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `user_id` BIGINT NOT NULL,
  `request_id` VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_hash` CHAR(64) CHARACTER SET ascii NOT NULL,
  `kind` VARCHAR(24) NOT NULL,
  `description` VARCHAR(1000) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  `resolution` VARCHAR(1000) NOT NULL DEFAULT '',
  `operator_id` BIGINT NULL,
  `active_user_id` BIGINT GENERATED ALWAYS AS (CASE WHEN `status` IN ('OPEN', 'PROCESSING') THEN `user_id` ELSE NULL END) STORED,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_request` (`user_id`, `request_id`),
  UNIQUE KEY `uk_active_user` (`active_user_id`),
  INDEX `idx_user` (`user_id`, `id`),
  INDEX `idx_status` (`status`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户隐私与账号注销申请表';

-- ----------------------------
-- 18. 掌柜操作审计日志表
-- ----------------------------
DROP TABLE IF EXISTS `t_admin_audit`;
CREATE TABLE `t_admin_audit` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `operator_id` BIGINT NOT NULL,
  `action` VARCHAR(100) NOT NULL,
  `target_id` VARCHAR(64) NOT NULL DEFAULT '',
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='掌柜后台关键操作审计表';

-- ----------------------------
-- 19. 掌柜写操作幂等锁表
-- ----------------------------
DROP TABLE IF EXISTS `t_admin_mutation`;
CREATE TABLE `t_admin_mutation` (
  `operator_id` BIGINT NOT NULL,
  `request_id` VARCHAR(64) NOT NULL,
  `action` VARCHAR(64) NOT NULL,
  `request_hash` CHAR(64) NOT NULL,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`operator_id`, `request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='掌柜资产调整防重提交表';

-- ----------------------------
-- 20. 履约动态游标表
-- ----------------------------
DROP TABLE IF EXISTS `t_activity_cursor`;
CREATE TABLE `t_activity_cursor` (
  `id` TINYINT PRIMARY KEY,
  `revision` BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='掌柜履约动态全局游标表';

INSERT INTO `t_activity_cursor` (`id`, `revision`) VALUES (1, 0);

-- ----------------------------
-- 21. 掌柜履约动态流表
-- ----------------------------
DROP TABLE IF EXISTS `t_admin_activity`;
CREATE TABLE `t_admin_activity` (
  `revision` BIGINT PRIMARY KEY,
  `kind` VARCHAR(24) NOT NULL,
  `order_id` BIGINT NOT NULL,
  `support_id` BIGINT NULL,
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='掌柜履约与售后动态流表';

-- ----------------------------
-- 22. 数据库迁移记录表
-- ----------------------------
CREATE TABLE IF NOT EXISTS `t_schema_migration` (
  `name` VARCHAR(200) PRIMARY KEY,
  `checksum` CHAR(64) NOT NULL,
  `state` VARCHAR(16) NOT NULL,
  `applied_time` DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='数据库迁移记录表';

SET FOREIGN_KEY_CHECKS = 1;
