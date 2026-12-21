#!/usr/bin/env python3
"""为菜库中的每道菜匹配独立图片，并阻止重复图与近相似图进入成品。"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import html
import io
import json
import math
import re
import shutil
import sys
import threading
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError


ROOT = Path(__file__).resolve().parents[1]
SOURCES = [
    ROOT / "apps/short-trip/server.mjs",
    ROOT / "apps/long-trip/server.mjs",
]
TARGET_DIRS = [
    ROOT / "apps/short-trip/public/assets/dishes",
    ROOT / "apps/long-trip/public/assets/dishes",
]
STAGING = Path("/tmp/xingjian-dish-images")
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    ),
    "Accept": "application/json,image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9",
    "Referer": "https://image.so.com/",
}

BLOCKED_HOST_WORDS = (
    "699pic", "redocn", "nipic", "photophoto", "58pic", "ibaotu", "huitu",
    "veer", "dreamstime", "shutterstock", "istockphoto", "gettyimages",
    "360buyimg", "jd.com", "taobao", "tmall", "pinduoduo", "alibaba",
    "zhaopin", "house", "fang.com", "58.com", "ganji",
)
BLOCKED_TITLE_RE = re.compile(
    r"图库|素材下载|正版图片|摄图网|昵图网|红动中国|包图网|千图网|视觉中国|"
    r"矢量图|海报模板|商品图|包装|旗舰店|多少钱|价格|团购|优惠券|"
    r"调料汁|调味料|预制菜|半成品|加盟|培训|招聘|房产|汽车",
    re.I,
)
FOOD_HINT_RE = re.compile(r"美食|菜|好吃|做法|正宗|特色|小吃|餐|味道|必吃|推荐|高清")
RECIPE_HOST_WORDS = (
    "xiachufang", "douguo", "meishichina", "tfysw", "xiangha", "xinshipu",
    "meishij", "hongshizihui", "citysbs",
)
REAL_PHOTO_HOST_WORDS = ("dpfile.com", "dianping.com", "meituan.net", "amap.com")
CITY_PREFIX_RE = re.compile(
    r"^(?:北京|上海|天津|重庆|哈尔滨|绍兴|温州|乐山|成都|杭州|苏州|南京|长沙|"
    r"武汉|广州|厦门|青岛|昆明|乌鲁木齐|海南|浙江|江苏|四川|黑龙江|湖南|湖北|"
    r"广东|福建|山东|云南|新疆|西藏|贵州|广西|甘肃|陕西|河南|河北|山西|内蒙古|"
    r"辽宁|吉林|安徽|江西|青海|宁夏|香港|澳门|台湾)"
)
GEO_PREFIX_RE = re.compile(
    r"^(?:内蒙古|黑龙江|哈尔滨|乌鲁木齐|石家庄|呼和浩特|回乡|朝鲜族|宁夏|"
    r"北京|上海|天津|重庆|"
    r"杭州|温州|绍兴|宁波|舟山|南京|苏州|扬州|无锡|合肥|福州|厦门|南昌|济南|"
    r"青岛|威海|烟台|曲阜|郑州|武汉|长沙|广州|佛山|南宁|桂林|北海|海口|三亚|"
    r"成都|乐山|贵阳|昆明|大理|香格里拉|拉萨|西安|兰州|敦煌|西宁|银川|香港|澳门|台北|"
    r"河南|河北|山西|辽宁|吉林|安徽|江西|青海|宁夏|台湾|新疆|西藏|云南|贵州|广西|"
    r"广东|福建|山东|浙江|江苏|安徽|湖南|湖北|四川|海南|甘肃|陕西|内蒙古|黑龙江)"
)
DISH_SEARCH_ALIASES = {
    "湘式香干": "湘式炒香干",
    "河南焖饼": "郑州焖饼",
    "鄱阳湖胖鱼头": "鄱湖胖鱼头",
    "回乡烤羊排": "宁夏烤羊排",
    "朝鲜族打糕": "延边打糕",
    "朝鲜族米肠": "米肠",
    "宁夏甜醅": "甜醅",
    "定胜糕": "杭州定胜糕",
    "桂花糖藕": "桂花糯米藕",
    "猫耳朵": "杭州猫耳朵",
    "东坡肉": "杭州东坡肉",
    "成都火锅": "成都火锅",
    "担担面": "担担面",
    "biangbiang面": "裤带面",
    "乐山油炸串串": "乐山油炸",
    "乐山钵钵鸡": "钵钵鸡",
    "台湾卤肉饭": "卤肉饭",
    "吉林煎粉": "煎粉",
    "唐山麻糖": "唐山蜂蜜麻糖",
    "大肠包小肠": "台湾大肠包小肠",
    "姜撞奶": "广东姜撞奶",
    "安庆水饺": "水饺",
    "山西碗托": "柳林碗托",
    "峨眉雪魔芋": "雪魔芋",
    "平遥牛肉": "平遥牛肉",
    "得莫利炖鱼": "得莫利炖鱼",
    "新疆大盘鸡": "大盘鸡",
    "新疆炒米粉": "新疆炒米粉",
    "柠檬鸭": "广西柠檬鸭",
    "椰子鸡": "椰子鸡火锅",
    "泉水鸡": "重庆泉水鸡",
    "海蛎煎": "厦门海蛎煎",
    "涮羊肉": "涮羊肉",
    "港式糖水": "广式糖水",
    "澳门猪扒包": "澳门猪扒包",
    "澳门肉干": "澳门牛肉干",
    "灰豆子": "兰州灰豆子",
    "炸蛎黄": "炸蛎黄",
    "烤包子": "新疆烤包子",
    "烤脑花": "重庆烤脑花",
    "烧肉粽": "闽南烧肉粽",
    "熨斗糕": "重庆熨斗糕",
    "猪脏粉": "温州猪脏粉",
    "秦镇凉皮": "秦镇米皮",
    "素卷圈": "天津素卷圈",
    "羊杂割": "山西羊杂割",
    "老友粉": "南宁老友粉",
    "花溪牛肉粉": "花溪牛肉粉",
    "花生汤": "厦门花生汤",
    "苏式汤面": "苏州汤面",
    "茯苓夹饼": "北京茯苓夹饼",
    "蛋烘糕": "成都蛋烘糕",
    "豆米火锅": "贵州豆米火锅",
    "锦州烧烤": "锦州烧烤",
    "门钉肉饼": "北京门钉肉饼",
    "非洲鸡": "澳门非洲鸡",
    "鲜花饼": "云南鲜花饼",
    "台湾太阳饼": "台中太阳饼",
    "咸鱼饼子": "大连咸鱼饼子",
    "新疆馕": "新疆馕",
    "格瓦斯": "格瓦斯",
    "郑州烤鸭": "汴京烤鸭",
    "长白山温泉蛋": "温泉蛋",
    "马迭尔冰棍": "马迭尔冰棍",
    "黄酒棒冰": "绍兴黄酒棒冰",
    "灯盏糕": "温州灯盏糕",
    "奶油小攀": "绍兴奶油小攀",
    "北京烤鸭": "北京烤鸭",
    "梨膏糖": "上海梨膏糖",
    "油泼面": "陕西油泼面",
    "天津包子": "天津狗不理包子",
    "甜茶": "拉萨甜茶",
    "糌粑": "藏族糌粑",
    "恋爱豆腐果": "贵阳恋爱豆腐果",
    "烤冷面": "东北烤冷面",
    "大列巴": "哈尔滨大列巴",
    "粘豆包": "东北粘豆包",
    "灯盏糕": "温州灯盏糕",
    "干菜龙山泥螺": "龙山泥螺",
    "酱爆箭鳗": "箭鳗",
    "榨菜烧拉钓鲻鱼": "鲻鱼",
    "菜卤蒸杭湾梅鱼": "梅鱼",
    "大头菜干扣肉": "菜干扣肉",
    "醋溜蛋饺肉皮糊": "肉皮糊",
    "练市酱羊肉": "酱羊肉",
    "安吉笋干煲": "笋干煲",
    "舟山鱼鲞": "鱼鲞",
    "岱山硬糕": "硬糕",
    "山南藏香猪": "藏香猪",
    "昌都人参果糕": "人参果糕",
    "那曲酸奶饼": "酸奶饼",
    "阿里牦牛酸奶": "牦牛酸奶",
    "日喀则酥油面疙瘩": "酥油面疙瘩",
    "伊犁马肠子": "马肠子",
    "牡丹江镜泊湖鱼": "镜泊湖鱼",
    "绥化酸菜炖粉条": "酸菜炖粉条",
    "桐庐米筛爬": "米筛爬",
    "爵溪鱼丸": "鱼丸",
    "翁垟鱼丸": "鱼丸",
    "龙港海鲜面": "海鲜面",
    "舥艚鱼饼": "鱼饼",
    "龙港炒米糖": "炒米糖",
    "文成山药面": "山药面",
    "顺溪黄年糕": "黄年糕",
    "泗溪九层糕": "九层糕",
    "嘉善白饼": "白饼",
    "海盐酱鸭": "酱鸭",
    "德清鱼汤饭": "鱼汤饭",
    "下渚湖鱼圆": "鱼圆",
    "赤岸豆皮素包": "豆皮素包",
    "磐安笋干": "笋干",
    "磐安药膳鸡": "药膳鸡",
    "定阳肉圆": "肉圆",
    "郭洞风肉": "风肉",
    "岱山带鱼": "带鱼",
    "嵊泗黄鱼": "黄鱼",
    "缙云土面": "土面",
    "遂昌黄米粿": "黄米粿",
    "遂昌竹炭鸡": "竹炭鸡",
    "缙云麻鸭": "麻鸭",
    "松阳薄饼": "薄饼",
    "松阳端午茶": "端午茶",
    "云和雪梨": "雪梨",
    "云和梯田田螺": "田螺",
    "云和油筒饼": "油筒饼",
    "云和豆腐娘": "豆腐娘",
    "庆元黄粿": "黄粿",
    "庆元社粿": "社粿",
    "景宁豆腐娘": "豆腐娘",
    "景宁畲家筒饼": "畲家筒饼",
}
DISH_QUERY_FIRST = {
    "得莫利炖鱼": "家常 做法 菜谱",
    "花溪牛肉粉": "家常 做法 菜谱",
    "格瓦斯": "饮品 实拍",
    "郑州烤鸭": "菜品 实拍",
    "马迭尔冰棍": "冰品 实拍",
    "梨膏糖": "小吃 实拍",
    "糌粑": "成品 美食",
}
CIXI_ARTICLE = "https://baijiahao.baidu.com/s?id=1688323606122365223&wfr=spider&for=pc"
DISH_DIRECT_SOURCES = {
    "干菜龙山泥螺": ("https://sghimages.shobserver.com/img/catch/2021/01/08/d450b995-96a1-42d2-a84a-1a307df1da10.jpg", "慈溪十大碗：干菜龙山泥螺"),
    "菜卤蒸杭湾梅鱼": ("https://sghimages.shobserver.com/img/catch/2021/01/08/667709be-0ecf-41df-935c-4441875be6ab.jpg", "慈溪十大碗：菜卤蒸杭湾梅鱼"),
    "榨菜烧拉钓鲻鱼": ("https://sghimages.shobserver.com/img/catch/2021/01/08/18aad281-bed2-40d2-bf5e-89f33a9b2ae7.jpg", "慈溪十大碗：榨菜烧拉钓鲻鱼"),
    "酱爆箭鳗": ("https://sghimages.shobserver.com/img/catch/2021/01/08/6171a25d-d2de-49b6-85a9-99f5287c182e.jpg", "慈溪十大碗：酱爆箭鳗"),
    "蒸三臭": ("https://sghimages.shobserver.com/img/catch/2021/01/08/f6092f5a-adc8-4f34-9de2-09b54e0f3841.jpg", "慈溪十大碗：蒸三臭"),
    "大头菜干扣肉": ("https://sghimages.shobserver.com/img/catch/2021/01/08/de7d497b-5773-4f82-a798-7f2d412d4860.jpg", "慈溪十大碗：大头菜干扣肉"),
    "腌沙蟹": ("https://sghimages.shobserver.com/img/catch/2021/01/08/f1c82961-8551-4ad6-8832-1ee032cf3614.jpg", "慈溪十大碗：腌沙蟹"),
    "醋溜蛋饺肉皮糊": ("https://sghimages.shobserver.com/img/catch/2021/01/08/4172bd52-7485-4109-bf02-d73ee1b270db.jpg", "慈溪十大碗：醋溜蛋饺肉皮糊"),
    "糖炒馒头": ("https://sghimages.shobserver.com/img/catch/2021/01/08/bf1258f6-005d-453c-bd4d-03894159f9cb.jpg", "慈溪十大碗：糖炒馒头"),
    "葱油海瓜子": ("https://sghimages.shobserver.com/img/catch/2021/01/08/ae222855-9e50-41a1-8816-292bf4ca8e2e.jpg", "慈溪十大碗：葱油海瓜子"),
}

DISH_PATTERN = re.compile(r'\[\s*"([^"]+)"\s*,\s*"([^"]+)"')
SEARCH_ENDPOINT = "https://image.so.com/j"
RECIPE_SITE_SCOPE = "site:xiachufang.com OR site:douguo.com OR site:meishichina.com"


@dataclass
class Candidate:
    name: str
    title: str
    image_url: str
    thumb_url: str
    page_url: str
    host: str
    width: int
    height: int
    score: float


def extract_dish_names() -> list[str]:
    text = SOURCES[0].read_text(encoding="utf-8")
    block = text[text.index("const DISH_CATALOG") : text.index("function placeItems")]
    names: list[str] = []
    seen: set[str] = set()
    for name, _flavor in DISH_PATTERN.findall(block):
        if name not in seen:
            seen.add(name)
            names.append(name)
    if len(names) < 400:
        raise RuntimeError(f"只解析到 {len(names)} 道菜，菜库解析可能已失效")
    return names


def clean_text(value: object) -> str:
    return re.sub(r"\s+", " ", html.unescape(str(value or ""))).strip()


def host_of(url: str) -> str:
    try:
        return urllib.parse.urlparse(url).hostname or ""
    except ValueError:
        return ""


def core_dish_name(name: str) -> str:
    core = GEO_PREFIX_RE.sub("", name).strip()
    return core if len(core) >= 2 else name


def search_name_for(dish: str) -> str:
    return DISH_SEARCH_ALIASES.get(dish, dish)


def title_matches(title: str, dish: str) -> bool:
    if dish in title:
        return True
    core = core_dish_name(dish)
    return core != dish and len(core) >= 3 and core in title and bool(FOOD_HINT_RE.search(title))


def candidate_score(item: dict, dish: str) -> float:
    search_name = search_name_for(dish)
    title = clean_text(item.get("title") or item.get("litetitle"))
    if not title or BLOCKED_TITLE_RE.search(title) or not title_matches(title, search_name):
        return -1
    image_url = str(item.get("img") or "")
    host = host_of(image_url)
    if not image_url.startswith(("http://", "https://")) or any(word in host for word in BLOCKED_HOST_WORDS):
        return -1
    suffix = urllib.parse.urlparse(image_url).path.lower()
    if suffix.endswith((".gif", ".svg", ".webp")):
        return -1
    try:
        width = int(item.get("width") or 0)
        height = int(item.get("height") or 0)
    except (TypeError, ValueError):
        width = height = 0
    if width and height:
        if width < 320 or height < 220:
            return -1
        ratio = width / height
        if ratio < 0.68 or ratio > 2.15:
            return -1
    score = 20.0
    if search_name in title:
        score += 60
    if title.startswith(search_name):
        score += 18
    if FOOD_HINT_RE.search(title):
        score += 14
    if width >= 700 and height >= 420:
        score += 18
    elif width >= 550 and height >= 340:
        score += 9
    if 1.15 <= (width / height if width and height else 1.3) <= 1.9:
        score += 8
    if len(title) <= 28:
        score += 5
    if re.search(r"之|中的|里的|教你|家常|秘制|最正宗|必吃", title):
        score += 4
    if "xiachufang" in host or "douguo" in host:
        score += 36
    elif any(word in host for word in RECIPE_HOST_WORDS):
        score += 24
    if any(word in host for word in REAL_PHOTO_HOST_WORDS):
        score += 15
    if re.search(r"&|＆|、|与|和", title):
        score -= 14
    if re.search(r"文化交融|美食之旅|千年传统|发展历程|饮食文化", title):
        score -= 12
    if re.search(r"合集|盘点|排行|哪些|大全|十种|几种", title):
        score -= 14
    if re.search(r"步骤图|做法步骤|用料|食材清单|教程", title):
        score -= 22
    if re.search(r"半成品|预制|礼盒|盒装|袋装|配料表", title):
        score -= 30
    return score


def search_candidates(dish: str, query_suffix: str = "美食") -> list[Candidate]:
    if query_suffix == "SITE_RECIPE":
        query = f"{RECIPE_SITE_SCOPE} {search_name_for(dish)}"
    else:
        query = f"{search_name_for(dish)} {query_suffix}"
    params = urllib.parse.urlencode(
        {"q": query, "src": "srp", "correct": query, "sn": 0, "pn": 60}
    )
    request = urllib.request.Request(f"{SEARCH_ENDPOINT}?{params}", headers=HEADERS)
    last_error: Exception | None = None
    payload: dict = {}
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=18) as response:
                next_payload = json.loads(response.read().decode("utf-8", "ignore"))
            if next_payload.get("list"):
                payload = next_payload
                break
            last_error = RuntimeError("搜索服务返回空列表")
        except Exception as error:  # noqa: BLE001
            last_error = error
        time.sleep(0.8 * (attempt + 1))
    else:
        raise RuntimeError(f"搜索失败：{last_error}")

    candidates: list[Candidate] = []
    seen_urls: set[str] = set()
    for item in payload.get("list") or []:
        if not isinstance(item, dict):
            continue
        score = candidate_score(item, dish)
        if score < 0:
            continue
        image_url = str(item.get("img") or "").strip()
        normalized = image_url.split("?", 1)[0]
        if normalized in seen_urls:
            continue
        seen_urls.add(normalized)
        candidates.append(
            Candidate(
                name=dish,
                title=clean_text(item.get("title") or item.get("litetitle")),
                image_url=image_url,
                thumb_url=str(item.get("thumb") or item.get("_thumb") or ""),
                page_url=str(item.get("link") or ""),
                host=host_of(image_url),
                width=int(item.get("width") or 0),
                height=int(item.get("height") or 0),
                score=score,
            )
        )
    return sorted(candidates, key=lambda item: item.score, reverse=True)


def fetch_bytes(url: str, referer: str, timeout: int = 15) -> bytes:
    headers = {**HEADERS, "Referer": referer or HEADERS["Referer"]}
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        content_type = response.headers.get_content_type()
        if not content_type.startswith("image/"):
            raise ValueError(f"不是图片：{content_type}")
        data = response.read(12 * 1024 * 1024 + 1)
    if len(data) > 12 * 1024 * 1024:
        raise ValueError("图片超过 12MB")
    if len(data) < 3500:
        raise ValueError("图片文件过小")
    return data


def load_image(data: bytes) -> Image.Image:
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except (UnidentifiedImageError, OSError) as error:
        raise ValueError(f"图片无法解码：{error}") from error
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        background = Image.new("RGB", image.size, (246, 242, 232))
        rgba = image.convert("RGBA")
        background.paste(rgba, mask=rgba.getchannel("A"))
        image = background
    else:
        image = image.convert("RGB")
    return image


def dct_matrix(size: int) -> np.ndarray:
    matrix = np.zeros((size, size), dtype=np.float64)
    factor = math.sqrt(1 / size)
    for k in range(size):
        alpha = factor if k == 0 else math.sqrt(2 / size)
        for n in range(size):
            matrix[k, n] = alpha * math.cos(math.pi * (2 * n + 1) * k / (2 * size))
    return matrix


DCT = dct_matrix(32)


def perceptual_hash(image: Image.Image) -> int:
    gray = np.asarray(image.convert("L").resize((32, 32), Image.Resampling.LANCZOS), dtype=np.float64)
    coeff = DCT @ gray @ DCT.T
    low = coeff[:8, :8].flatten()
    median = float(np.median(low[1:]))
    bits = 0
    for index, value in enumerate(low):
        if value > median:
            bits |= 1 << index
    return bits


def hamming(left: int, right: int) -> int:
    return (left ^ right).bit_count()


def validate_image(image: Image.Image, dish: str, title: str) -> tuple[bool, str]:
    width, height = image.size
    if width < 320 or height < 220:
        return False, f"分辨率过低 {width}×{height}"
    if width / height < 0.68 or width / height > 2.15:
        return False, f"比例不合适 {width}×{height}"
    gray = np.asarray(image.convert("L").resize((64, 64)), dtype=np.float32)
    if float(gray.std()) < 12:
        return False, "画面过于单一"
    search_name = search_name_for(dish)
    core = core_dish_name(search_name)
    if search_name not in title and core not in title:
        return False, "标题未包含菜名"
    return True, ""


def save_processed(image: Image.Image, target: Path) -> None:
    # 统一裁切为 4:3，既适合 88px 卡片，也能在 126px 门店弹窗中完整展示主体。
    processed = ImageOps.fit(image, (720, 540), method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
    processed.save(target, "JPEG", quality=84, optimize=True, progressive=True)


def safe_slug(name: str, index: int) -> str:
    digest = hashlib.sha1(name.encode("utf-8")).hexdigest()[:8]
    return f"{index:03d}-{digest}.jpg"


def process_one(
    index: int,
    dish: str,
    accepted: list[tuple[str, int]],
    accepted_lock: threading.Lock,
    used_hashes: set[str],
    used_hosts: set[str],
    blocked_phashes: list[int],
) -> tuple[str, dict | None, str]:
    errors: list[str] = []
    seen_urls: set[str] = set()
    # 逐套查询尝试；“美食 做法”能拿到菜谱实拍和餐馆实拍，失败时再换“菜 图片”。
    first_suffix = DISH_QUERY_FIRST.get(dish, "美食 做法")
    for query_suffix in (first_suffix, "菜 图片", "家常 做法 菜谱", "成品 美食", "SITE_RECIPE"):
        if query_suffix == first_suffix and dish in DISH_DIRECT_SOURCES:
            direct_url, direct_title = DISH_DIRECT_SOURCES[dish]
            candidate_pool = [
                Candidate(
                    name=dish,
                    title=direct_title,
                    image_url=direct_url,
                    thumb_url="",
                    page_url=CIXI_ARTICLE,
                    host=host_of(direct_url),
                    width=1080,
                    height=720,
                    score=999,
                )
            ]
        else:
            try:
                candidate_pool = search_candidates(dish, query_suffix)
            except Exception as error:  # noqa: BLE001
                errors.append(f"搜索 {query_suffix}: {error}")
                continue
        # 先尝试最可信的候选；只有整套查询都没通过时才启动下一套查询。
        for candidate in candidate_pool[:16]:
            if not candidate.image_url or candidate.image_url in seen_urls:
                continue
            seen_urls.add(candidate.image_url)
            for url in (candidate.image_url, candidate.thumb_url):
                if not url:
                    continue
                try:
                    data = fetch_bytes(url, candidate.page_url)
                    content_hash = hashlib.sha256(data).hexdigest()
                    with accepted_lock:
                        if content_hash in used_hashes:
                            raise ValueError("与已选图片字节完全相同")
                    image = load_image(data)
                    ok, reason = validate_image(image, dish, candidate.title)
                    if not ok:
                        raise ValueError(reason)
                    pHash = perceptual_hash(image)
                    with accepted_lock:
                        if content_hash in used_hashes:
                            raise ValueError("与已选图片字节完全相同")
                        nearest = min((hamming(pHash, other_hash) for _, other_hash in accepted), default=64)
                        blocked_nearest = min((hamming(pHash, other_hash) for other_hash in blocked_phashes), default=64)
                        if nearest <= 10 or blocked_nearest <= 8:
                            raise ValueError(
                                f"与已有或旧版菜品图片过于相似（已选 {nearest} / 旧版 {blocked_nearest}）"
                            )
                        used_hashes.add(content_hash)
                        accepted.append((dish, pHash))
                    filename = safe_slug(dish, index)
                    output = STAGING / "catalog" / filename
                    output.parent.mkdir(parents=True, exist_ok=True)
                    save_processed(image, output)
                    record = {
                        "image": f"assets/dishes/catalog/{filename}",
                        "name": dish,
                        "imageTitle": candidate.title[:180],
                        "sourceHost": candidate.host,
                        "sourcePage": candidate.page_url,
                        "sourceKind": "public-image-search",
                        "licenseNote": "公开网页图片，仅作菜品识别与展示参考",
                    }
                    return dish, record, ""
                except Exception as error:  # noqa: BLE001
                    errors.append(f"{host_of(url)}: {error}")
                    continue
    tail = "；".join(errors[-3:])
    return dish, None, f"没有通过校验的候选图（{tail}）"


def apply_to_projects(manifest: dict[str, dict]) -> None:
    for target_dir in TARGET_DIRS:
        catalog_dir = target_dir / "catalog"
        if catalog_dir.exists():
            shutil.rmtree(catalog_dir)
        shutil.copytree(STAGING / "catalog", catalog_dir)
        (target_dir / "dish-images.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--names", default="", help="只测试指定菜名，逗号分隔")
    parser.add_argument("--resume", action="store_true", help="保留暂存成果，只补做缺失菜品")
    parser.add_argument("--replace", default="", help="替换指定菜名，逗号分隔；需与 --resume 同用")
    parser.add_argument("--apply", action="store_true", help="校验完整后同步到两个模块")
    args = parser.parse_args()

    all_names = extract_dish_names()
    if args.names:
        selected = [item.strip() for item in args.names.split(",") if item.strip()]
        missing = [item for item in selected if item not in all_names]
        if missing:
            raise SystemExit(f"菜库中不存在：{', '.join(missing)}")
        names = selected
    else:
        names = all_names[: args.limit] if args.limit else all_names

    if STAGING.exists() and not args.resume:
        shutil.rmtree(STAGING)
    (STAGING / "catalog").mkdir(parents=True, exist_ok=True)
    accepted: list[tuple[str, int]] = []
    accepted_lock = threading.Lock()
    used_hashes: set[str] = set()
    used_hosts: set[str] = set()
    blocked_phashes: list[int] = []
    replace_names = {item.strip() for item in args.replace.split(",") if item.strip()}
    if replace_names - set(all_names):
        raise SystemExit(f"--replace 中包含菜库不存在的菜名：{', '.join(sorted(replace_names - set(all_names)))}")
    results: dict[str, dict] = {}
    failures: dict[str, str] = {}

    if args.resume and (STAGING / "dish-images.json").exists():
        existing = json.loads((STAGING / "dish-images.json").read_text(encoding="utf-8"))
        for dish, record in existing.items():
            image_path = STAGING / "catalog" / Path(record.get("image", "")).name
            if not image_path.exists():
                continue
            data = image_path.read_bytes()
            image = load_image(data)
            if dish in replace_names:
                blocked_phashes.append(perceptual_hash(image))
                continue
            accepted.append((dish, perceptual_hash(image)))
            used_hashes.add(hashlib.sha256(data).hexdigest())
            results[dish] = record
        print(f"断点续跑：载入已有 {len(results)} 道菜。", flush=True)
    pending_names = [name for name in names if name not in results]

    started = time.time()
    print(f"开始处理 {len(pending_names)} 道菜，并发 {args.workers}…", flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = {
            pool.submit(
                process_one,
                all_names.index(name) + 1,
                name,
                accepted,
                accepted_lock,
                used_hashes,
                used_hosts,
                blocked_phashes,
            ): name
            for name in pending_names
        }
        completed = 0
        for future in concurrent.futures.as_completed(futures):
            dish, record, error = future.result()
            completed += 1
            if record:
                results[dish] = record
            else:
                failures[dish] = error
            if completed % 25 == 0 or completed == len(pending_names):
                print(
                    f"进度 {completed}/{len(pending_names)} · 已具备 {len(results)}/{len(names)} · 失败 {len(failures)} · "
                    f"{time.time() - started:.1f}s",
                    flush=True,
                )

    ordered_results = {name: results[name] for name in names if name in results}
    (STAGING / "dish-images.json").write_text(
        json.dumps(ordered_results, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"已写入暂存清单：{STAGING / 'dish-images.json'}")
    if failures:
        print("未完成的菜品：", flush=True)
        for name, error in failures.items():
            print(f"  - {name}: {error}", flush=True)
    if args.apply:
        if args.names or args.limit:
            raise SystemExit("测试模式不允许 --apply，请先进行全量处理")
        if failures or len(ordered_results) != len(all_names):
            raise SystemExit(
                f"完整度校验失败：菜库 {len(all_names)} 道，仅成功 {len(ordered_results)} 道，拒绝覆盖线上资源"
            )
        apply_to_projects(ordered_results)
        print(f"已同步到两个独立模块：{len(ordered_results)} 道菜，每道 1 张独立图片。")
    return 0 if not failures else 2


if __name__ == "__main__":
    sys.exit(main())
