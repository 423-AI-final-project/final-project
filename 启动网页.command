#!/bin/zsh
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js。请先安装 Node.js 22.5 或更高版本。"
  echo "按任意键关闭窗口。"
  read -k 1
  exit 1
fi

if [ ! -f ".env" ]; then
  echo "缺少 .env 配置文件，请确认完整项目文件夹没有被拆散。"
  echo "按任意键关闭窗口。"
  read -k 1
  exit 1
fi

echo "正在启动行间旅行网站..."
echo "启动后请在浏览器打开：http://localhost:3100"
echo "保持这个终端窗口打开；停止网站请按 Control + C。"
(sleep 2; open "http://localhost:3100") &
exec npm start
