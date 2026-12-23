import { useContext, type ReactNode } from 'react';
import { TourContext } from '../tour/TourContext';
const paths = {
  font: 'M3 19 9 4l6 15M5 14h8m3-4h6m-3 0v9',
  palette: 'M12 3a9 9 0 100 18c2 0 3-1 2-3s0-3 2-3h2c5 0 3-12-6-12zM7 10h1m3-3h1m4 2h1',
  bell: 'M4 17h16l-2-4V9a6 6 0 00-12 0v4zM10 20q2 2 4 0',
  message: 'M3 4h18v13H9l-6 4z',
  help: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9 8a3 3 0 116 1c0 2-3 2-3 5m0 3v.1',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 018 0v3',
  exit: 'M10 3H4v18h6m-1-9h12m-4-4 4 4-4 4',
};
export function RowLabel({ icon, children }: { icon: keyof typeof paths; children: ReactNode }) {
  return (
    <span className="me-label">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={paths[icon]} />
      </svg>
      {children}
    </span>
  );
}

const helpTopics = [
  [
    '附近推荐和 AI 对话',
    '允许定位或搜索城市后，按景点、美食、住宿筛选。放大地图可查看更多地点，点图标可查看地点详情。也可以向旅行助手询问当地美食，或选中行程后询问哪天安排较紧。',
  ],
  [
    '编辑资料和旅行偏好',
    '在「我的」点「编辑资料」，修改昵称、旅行主题、节奏、交通方式和每日预算。新建时会带入这些偏好。本次修改不会写回账号，点「恢复我的偏好」可重新带入。预算仅供记录。',
  ],
  [
    '创建和调整行程',
    '新建行程时选好目的地、日期和景点。生成后，选择具体日期，点「＋景点/活动」添加地点，点「调整行程」更换日期或顺序。新增景点会排在已有景点之后，避开活动时段。当天排不下时可改选日期。',
  ],
  [
    '行程列表和封面',
    '左滑行程卡片可置顶、置底或删除行程。三个以内的景点各展示一张照片，超过三个时优先展示三个代表性景点。多张照片每 3 秒切换一次，左下角显示景点名称。',
  ],
  [
    '查找游玩攻略',
    '在行程工具的「攻略」里输入关键词，点「去小红书搜索」。微信里没有打开时，按提示选择「在浏览器中打开」，再点一次搜索。也可以复制关键词，到小红书粘贴搜索。',
  ],
  [
    '住宿和交通',
    '在行程详情右上角打开「住宿」，按日期分段添加酒店。从搜索结果选定位置后才能计算路线。酒店名或地址过长时可左右滑动。进入「交通」查看当地各段路线和用时。',
  ],
  [
    '车票、航班和提醒',
    '在「出发」添加车票或航班，按北京时间填写票面信息，为每张票设置出发提醒。购票和值机提醒可分别开启。在「我的」的消息通知中开启定时出行提醒后，打开应用时可查看最近一小时到期的购票和值机提醒。',
  ],
  [
    '行李清单和待办红点',
    '在「行李」查看出行天气，直接添加物品或展开「推荐物品」批量加入。装好一件就勾选一件，全部勾选后行程旁的红点会消失。',
  ],
  [
    '足迹和手账',
    '点地图标记选择到访位置，点空白处选取坐标。关联行程后，足迹会带上行程名标签。写手账时可以一次选取多张图片，每篇最多 9 张，上传前会自动压缩。',
  ],
  [
    '登录和账号安全',
    '在个人设备上勾选「此设备 7 天内免登录」。扫码时若打开了不同浏览器，可能需要重新登录。更改密码、绑定联系方式或注销账号，请进入「我的」中的「账号安全」。',
  ],
];

export function UsageHelp() {
  const tour = useContext(TourContext);
  return (
    <details className="usage-help">
      <summary data-tour="help">
        <RowLabel icon="help">使用帮助</RowLabel>
      </summary>
      {tour && (
        <div className="tour-replay">
          <button type="button" onClick={() => tour.replay('intro')}>
            重看新手引导
          </button>
          <button type="button" onClick={() => tour.replay('trip')}>
            重看行程引导
          </button>
        </div>
      )}
      {helpTopics.map(([title, text]) => (
        <details key={title}>
          <summary>{title}</summary>
          <p>{text}</p>
        </details>
      ))}
    </details>
  );
}
