#!/usr/bin/env python3
"""PPT 우하단 1/4 블록용 이미지 생성 (1600x900).

축소돼도 읽히도록 글자는 크게(최소 ~30px), 내용은 최소로.
왼쪽: 그림 2장 세로 배치
  그림 1. 다수 웨이퍼 맵 -> AI 학습 -> good/bad 불량맵 (edge·center 수율 저하)
  그림 2. 불량맵 반투명 배경 + ILP shot 접촉 최적화 맵
오른쪽: 핵심만 담은 글 설명.
"""
import numpy as np
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.patches import Circle, FancyBboxPatch, Patch, Rectangle
from matplotlib.lines import Line2D

for path in (
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
):
    font_manager.fontManager.addfont(path)
plt.rcParams["font.family"] = "Noto Sans CJK JP"
plt.rcParams["axes.unicode_minus"] = False

OUT = "/home/hatch/workspace/wafer_ilp/wafer_ilp_slide_block.png"
GOOD_C, BAD_C = "#2e9e6b", "#d64541"
NAVY, GRAY, INK = "#1f3a93", "#9aa0a6", "#1a1a2e"
# dpi=100 기준: 1pt = 1.389px. 최소 글자 ~30px = 21.6pt
FS_TITLE, FS_HEAD, FS_BODY, FS_CAP = 32, 24, 22, 21.5

R = 15.5
coords = np.arange(-16, 16)


def make_map(seed, edge_w, center_w, center_sigma=3.4, random_p=0.02):
    """edge ring + center cluster 불량 패턴의 good/bad 맵 생성."""
    rng = np.random.default_rng(seed)
    dies = []
    for x in coords:
        for y in coords:
            r = np.hypot(x + 0.5, y + 0.5)
            if r > R - 0.3:
                continue
            p_bad = random_p
            if r > 12.2:  # edge ring
                p_bad += edge_w * (r - 12.2) / 3.0
            p_bad += center_w * np.exp(-r**2 / (2 * center_sigma**2))  # center
            dies.append((x, y, rng.random() < min(p_bad, 0.97)))
    return dies


# 학습된 맵: edge와 center 모두 수율 저하, 중간 반경은 양호
learned = make_map(seed=7, edge_w=0.95, center_w=1.0, center_sigma=3.8)
die_map = {(x, y): bad for x, y, bad in learned}

# 썸네일용 원본 맵들 (패턴이 조금씩 다름)
thumbs = [
    make_map(seed=11, edge_w=1.0, center_w=0.35),
    make_map(seed=23, edge_w=0.35, center_w=1.0),
    make_map(seed=37, edge_w=0.7, center_w=0.7, random_p=0.05),
]

# ---------------------------------------------------------------- shot 선택 (ILP 대용 규칙)
SHOT = 4
shots = []
for sx in range(-16, 16, SHOT):
    for sy in range(-16, 16, SHOT):
        cells = [(x, y) for x in range(sx, sx + SHOT)
                 for y in range(sy, sy + SHOT) if (x, y) in die_map]
        if len(cells) < 4:
            continue
        n_good = sum(1 for c in cells if not die_map[c])
        selected = n_good >= 6 and n_good / len(cells) >= 0.45
        shots.append((sx, sy, cells, n_good, selected))

sel = [s for s in shots if s[4]]
n_good = sum(1 for _, _, b in learned if not b)
print(f"dies={len(learned)} good={n_good} bad={len(learned)-n_good}")
print(f"shots={len(shots)} selected={len(sel)} skipped={len(shots)-len(sel)}")
print(f"good coverage={sum(s[3] for s in sel)/n_good:.1%}")


def draw_wafer(ax, cx, cy, radius, dies, alpha, lw=0.3):
    """중심 (cx,cy), 반경 radius인 웨이퍼 맵을 그림. die 좌표는 -16..16 기준 스케일."""
    s = radius / 16.0
    ax.add_patch(Circle((cx, cy), radius * 1.035, facecolor="#f4f6f8",
                        edgecolor="#5f6368", lw=1.4, zorder=0))
    for x, y, bad in dies:
        ax.add_patch(Rectangle((cx + x * s, cy + y * s), 0.88 * s, 0.88 * s,
                               facecolor=BAD_C if bad else GOOD_C,
                               edgecolor="white", lw=lw, alpha=alpha, zorder=1))


# ---------------------------------------------------------------- figure
fig = plt.figure(figsize=(16, 9), dpi=100)
fig.patch.set_facecolor("white")

fig.text(0.035, 0.94, "AI 불량맵 기반 Probe Card Shot 접촉 최적화 (ILP)",
         fontsize=FS_TITLE, fontweight="bold", color=INK, va="center")
fig.add_artist(Line2D([0.035, 0.965], [0.885, 0.885], color=NAVY, lw=2.4,
                      transform=fig.transFigure, clip_on=False))

def draw_ai_icon(ax, cx, cy, size=14):
    """신경망 노드 다이어그램을 담은 둥근 배지 형태의 AI 심볼."""
    h = size / 2
    # 그림자
    ax.add_patch(FancyBboxPatch((cx - h + 0.5, cy - h - 0.7), size, size,
                                boxstyle="round,pad=0,rounding_size=3.2",
                                facecolor="#1a1a2e", alpha=0.18, edgecolor="none",
                                zorder=5))
    # 배지 바탕: 파랑 -> 보라 그라데이션 느낌 (반투명 레이어 겹침)
    ax.add_patch(FancyBboxPatch((cx - h, cy - h), size, size,
                                boxstyle="round,pad=0,rounding_size=3.2",
                                facecolor="#2f6fed", edgecolor="none", zorder=6))
    badge = FancyBboxPatch((cx - h, cy - h), size, size,
                           boxstyle="round,pad=0,rounding_size=3.2",
                           facecolor="#7b3fe4", alpha=0.55, edgecolor="none", zorder=7)
    ax.add_patch(badge)
    glow = Circle((cx + h * 0.55, cy + h * 0.6), h * 0.95,
                  facecolor="#b388ff", alpha=0.35, edgecolor="none", zorder=7)
    glow.set_clip_path(badge)
    ax.add_patch(glow)
    ax.add_patch(FancyBboxPatch((cx - h, cy - h), size, size,
                                boxstyle="round,pad=0,rounding_size=3.2",
                                facecolor="none", edgecolor="#ffffff",
                                alpha=0.35, lw=1.6, zorder=10))
    # 신경망: 3-4-3 노드 + 연결선
    layers = [(-3.9, [-3.4, 0, 3.4]),
              (0.0, [-4.6, -1.55, 1.55, 4.6]),
              (3.9, [-3.4, 0, 3.4])]
    for (x1, ys1), (x2, ys2) in zip(layers, layers[1:]):
        for y1 in ys1:
            for y2 in ys2:
                ax.plot([cx + x1, cx + x2], [cy + y1, cy + y2],
                        color="white", alpha=0.45, lw=1.1, zorder=8)
    for x, ys in layers:
        for y in ys:
            ax.add_patch(Circle((cx + x, cy + y), 1.05, facecolor="white",
                                edgecolor="#dbe7ff", lw=1.2, zorder=9))
            ax.add_patch(Circle((cx + x, cy + y), 0.42, facecolor="#5b8cff",
                                edgecolor="none", zorder=10))
    # 반짝임
    for sx, sy, ss in [(cx + h - 1.6, cy + h - 1.4, 0.85),
                       (cx - h + 1.5, cy - h + 1.6, 0.6)]:
        ax.plot([sx - ss, sx + ss], [sy, sy], color="white", alpha=0.9,
                lw=1.6, solid_capstyle="round", zorder=11)
        ax.plot([sx, sx], [sy - ss, sy + ss], color="white", alpha=0.9,
                lw=1.6, solid_capstyle="round", zorder=11)


# ---- 그림 1: 다수 맵(세로 배치) -> 한곳으로 수렴 -> AI 심볼 -> 학습된 맵
ax1 = fig.add_axes([0.01, 0.56, 0.485, 0.31])
ax1.set_aspect("equal")
ax1.axis("off")
ax1.set_xlim(0, 100)
ax1.set_ylim(0, 42)

thumb_cys = [34.5, 22, 9.5]
for thumb, tcy in zip(thumbs, thumb_cys):
    draw_wafer(ax1, cx=14, cy=tcy, radius=5.8, dies=thumb, alpha=0.55)
ax1.text(3.2, 22, "웨이퍼 맵 다수", ha="center", va="center", rotation=270,
         fontsize=FS_CAP, color="#3c4043")

# 세 맵에서 AI 심볼 한곳으로 모이는 곡선 화살표
for tcy in thumb_cys:
    rad = (22 - tcy) * 0.016
    ax1.annotate("", xy=(31.0, 22), xytext=(20.5, tcy),
                 arrowprops=dict(arrowstyle="->", color=NAVY, lw=2.6,
                                 shrinkA=0, shrinkB=0,
                                 connectionstyle=f"arc3,rad={rad:.3f}"))

draw_ai_icon(ax1, cx=39, cy=22, size=15)

ax1.annotate("", xy=(62.5, 22), xytext=(48, 22),
             arrowprops=dict(arrowstyle="->", color=NAVY, lw=3))

draw_wafer(ax1, cx=82, cy=21, radius=17, dies=learned, alpha=0.75)

fig.text(0.252, 0.55,
         "그림 1. 다수 웨이퍼 맵을 AI 학습해 생성한\n"
         "good/bad 불량맵 (edge·center 수율 저하)",
         ha="center", va="top", fontsize=FS_CAP, color="#3c4043", linespacing=1.4)

# ---- 그림 2: 반투명 불량맵 + ILP shot 오버레이
ax2 = fig.add_axes([0.01, 0.165, 0.485, 0.285])
ax2.set_aspect("equal")
ax2.axis("off")
ax2.set_xlim(-16.9, 16.9)
ax2.set_ylim(-16.9, 16.9)

draw_wafer(ax2, cx=0, cy=0, radius=16, dies=learned, alpha=0.35)
ax2.plot([0], [-16.6], marker="v", color="#5f6368", ms=8, clip_on=False, zorder=5)

for sx, sy, cells, ng, selected in shots:
    if selected:
        ax2.add_patch(Rectangle((sx + 0.12, sy + 0.12), SHOT - 0.24, SHOT - 0.24,
                                facecolor="none", edgecolor=NAVY, lw=2.2, zorder=3))
        for (x, y) in cells:
            ax2.plot(x + 0.5, y + 0.5, marker="o", ms=3.2,
                     color=NAVY, alpha=0.85, zorder=4)
    else:
        ax2.add_patch(Rectangle((sx + 0.12, sy + 0.12), SHOT - 0.24, SHOT - 0.24,
                                facecolor="white", alpha=0.45,
                                edgecolor=GRAY, lw=1.3, linestyle=(0, (4, 3)), zorder=3))
        ax2.plot([sx + 0.7, sx + SHOT - 0.7], [sy + 0.7, sy + SHOT - 0.7],
                 color="#c0392b", lw=1.8, alpha=0.8, zorder=4)
        ax2.plot([sx + 0.7, sx + SHOT - 0.7], [sy + SHOT - 0.7, sy + 0.7],
                 color="#c0392b", lw=1.8, alpha=0.8, zorder=4)

# 범례 (그림 2 오른쪽 빈 공간에 수동 배치)
legend_items = [
    ("patch", GOOD_C, 0.55, "Good"),
    ("patch", BAD_C, 0.55, "Bad"),
    ("line", NAVY, 1.0, "선택 Shot"),
    ("dash", GRAY, 1.0, "제외 Shot"),
]
for i, (kind, color, alpha, label) in enumerate(legend_items):
    ly = 0.375 - i * 0.052
    if kind == "patch":
        fig.add_artist(Rectangle((0.388, ly - 0.011), 0.03, 0.022,
                                 facecolor=color, alpha=alpha, edgecolor="none",
                                 transform=fig.transFigure, clip_on=False))
    else:
        fig.add_artist(Line2D([0.388, 0.418], [ly, ly], color=color, lw=2.6,
                              linestyle=(0, (4, 3)) if kind == "dash" else "-",
                              transform=fig.transFigure, clip_on=False))
    fig.text(0.428, ly, label, fontsize=FS_CAP, color="#202124", va="center")

fig.text(0.252, 0.115,
         "그림 2. 불량맵을 반투명으로 깔고\n"
         "ILP로 최적화한 shot 접촉 맵",
         ha="center", va="top", fontsize=FS_CAP, color="#3c4043", linespacing=1.4)

# ---- 오른쪽: 글 설명 (핵심만)
tx = fig.add_axes([0.52, 0.03, 0.455, 0.84])
tx.axis("off")
tx.set_xlim(0, 10)
tx.set_ylim(0, 10)

sections = [
    ("접근 방법", [
        "웨이퍼 맵 다수 → AI 학습 → good/bad 맵",
        "불량맵을 반투명으로 깔고 shot 최적화",
    ]),
    ("ILP 최적화", [
        "good 접촉 최대화, bad 접촉·shot 최소화",
        "good die 커버리지 확보, 중복 접촉 제한",
    ]),
    ("기대 효과", [
        "bad 접촉 감소 → probe card 수명 개선",
        "shot 수 절감 → 테스트 시간 단축",
    ]),
]

y = 9.72
for title, bullets in sections:
    tx.add_patch(Rectangle((0.02, y - 0.34), 0.10, 0.5, facecolor=NAVY, edgecolor="none"))
    tx.text(0.32, y - 0.09, title, fontsize=FS_HEAD, fontweight="bold",
            color=INK, va="center")
    y -= 0.82
    for b in bullets:
        tx.text(0.34, y, "•", fontsize=FS_BODY, color=NAVY, va="center")
        tx.text(0.72, y, b, fontsize=FS_BODY, color="#202124", va="center")
        y -= 0.72
    y -= 0.42

# 핵심 박스
tx.add_patch(FancyBboxPatch((0.02, y - 1.28), 9.75, 1.42,
                            boxstyle="round,pad=0.05,rounding_size=0.18",
                            facecolor="#e8eefb", edgecolor=NAVY, lw=1.4))
tx.text(4.9, y - 0.38, "핵심: 불량 구간은 건너뛰고",
        ha="center", fontsize=FS_BODY, fontweight="bold", color=NAVY, va="center")
tx.text(4.9, y - 1.02, "양품 die만 골라 접촉",
        ha="center", fontsize=FS_BODY, fontweight="bold", color=NAVY, va="center")

fig.savefig(OUT, dpi=100, facecolor="white")
print("saved", OUT)
