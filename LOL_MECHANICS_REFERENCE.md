# Tài liệu Tham chiếu Cơ chế League of Legends (`2D-LoL`)

> Tài liệu tổng hợp các cơ chế cốt lõi, công thức tính sát thương, chỉ số, tài nguyên, kinh tế, lính, trụ, rừng, tầm nhìn và khống chế của **League of Legends (LoL)** — kèm bảng đối chiếu trực tiếp với hằng số và mã nguồn hiện tại trong `packages/shared/src/` để làm chuẩn tham chiếu trong quá trình phát triển `2D-LoL`.
>
> *Lưu ý: Một số giá trị nhỏ (như thời gian ra lính, giáp trụ, tầm nhìn, vàng mỗi giây) trong LoL gốc có thể tinh chỉnh nhẹ theo từng mùa giải; cột `2D-LoL` ghi nhận cấu hình nén hiện tại giúp trận đấu gói gọn khoảng 15–20 phút.*

---

## Mục lục
1. [Tổng quan & Hằng số Không gian / Thời gian](#1-tổng-quan--hằng-số-không-gian--thời-gian)
2. [Hệ thống Chỉ số & Tăng trưởng theo Cấp độ](#2-hệ-thống-chỉ-số--tăng-trưởng-theo-cấp-độ)
3. [Công thức Tính Sát thương, Xuyên Giáp/Kháng Phép & Hồi phục](#3-công-thức-tính-sát-thương-xuyên-giápkháng-phép--hồi-phục)
4. [Tài nguyên Tướng (Resources)](#4-tài-nguyên-tướng-resources)
5. [Kinh tế, Vàng, Lính & Bảng XP Cấp 1–18](#5-kinh-tế-vàng-lính--bảng-xp-cấp-118)
6. [Công trình, Turret Aggro & Chống Đẩy Lén (Backdoor)](#6-công-trình-turret-aggro--chống-đẩy-lén-backdoor)
7. [Rừng, Bùa & Mục tiêu Lớn](#7-rừng-bùa--mục-tiêu-lớn)
8. [Tầm nhìn, Bụi cỏ, Tàng hình, Biến về & Hồi sinh](#8-tầm-nhìn-bụi-cỏ-tàng-hình-biến-về--hồi-sinh)
9. [Hệ thống Khống chế (CC, Tenacity & Slow Stacking)](#9-hệ-thống-khống-chế-cc-tenacity--slow-stacking)
10. [Đối chiếu với Codebase `2D-LoL` & Lộ trình Mở rộng](#10-đối-chiếu-với-codebase-2d-lol--lộ-trình-mở-rộng)

---

## 1. Tổng quan & Hằng số Không gian / Thời gian

| Thông số | LoL gốc (Summoner's Rift) | `2D-LoL` hiện tại | Ghi chú |
| :--- | :--- | :--- | :--- |
| **Server Tick Rate** | **30 Hz** (`33.33 ms/tick`) | **30 Hz** (`TICK_RATE = 30`) | Client dùng nội suy (interpolation) để hiển thị mượt 60 FPS |
| **Kích thước Bản đồ** | ~`14,870 × 14,870` units | `8,000 × 8,000` units (`WORLD_SIZE`) | Tỷ lệ nén ~`0.54×` giúp di chuyển nhanh hơn |
| **Lưới Va chạm / NavGrid** | Polygon / cell nội bộ | `200 × 200` cells (`GRID_CELL = 40`) | Rút trích từ `Summoner's_Rift_Minimap.webp` |
| **Gameplay Radius (Hitbox)** | `55` – `80` units (tùy tướng) | `HERO_RADIUS = 30` units | Yordle ~55, tướng thường ~65, tanker to ~80 |
| **Vị trí Tế đàn (Fountain)** | Góc dưới-trái / trên-phải | Blue `(340, 7660)`, Red `(7660, 340)` | Bán kính hồi máu `380`, bán kính Shop `560` |

### Phân biệt Edge-to-Edge và Center-to-Center
- **Đòn đánh thường (Basic Attacks) — `Edge-to-Edge`**: Đo từ mép ngoài hitbox người đánh tới mép ngoài hitbox mục tiêu:
  $$\text{Reach}_{\text{auto}} = \text{AttackRange} + R_{\text{attacker}} + R_{\text{target}}$$
- **Phần lớn Kỹ năng định hướng & chỉ định (Spells) — `Center-to-Center`**: Đo từ tâm người dùng tới tâm mục tiêu.
  - *Hệ quả thực tế*: Một tướng đánh xa tầm 550 có thể đánh thường xa hơn một kỹ năng chỉ định tầm 625 khi đối đầu với tướng có hitbox lớn (tanker/quái to).

---

## 2. Hệ thống Chỉ số & Tăng trưởng theo Cấp độ

### 2.1. Công thức Tăng trưởng Chỉ số theo Cấp (Stat Growth)
Trong LoL gốc, chỉ số theo cấp **không tuyến tính** mà dùng đường cong giúp cân bằng giai đoạn đầu–giữa–cuối trận (ở cấp 18 đạt tổng tăng trưởng tương đương ~130% mô hình tuyến tính đơn giản):

$$\text{Stat}(n) = \text{Base} + \text{Growth} \times (n - 1) \times \big(0.7025 + 0.0175 \times (n - 1)\big)$$

Trong đó:
- `Base`: Chỉ số ở cấp 1.
- `Growth`: Hệ số tăng trưởng mỗi cấp.
- `n`: Cấp độ hiện tại (`1` → `18`).

> **Trong `2D-LoL` hiện tại** (`simulation.ts`): Đang dùng tăng trưởng tuyến tính `Base + Growth × (level - 1)`. Rất dễ đọc và đủ dùng giai đoạn hiện tại; có thể chuyển sang công thức Riot nếu muốn cân bằng sức mạnh giữa trận sát LoL gốc hơn.

### 2.2. Tốc độ Đánh (Attack Speed) & Attack Windup
- **Công thức**:
  $$\text{Total AS} = \min\Big(2.50,\ \text{Base AS} + (\text{Bonus AS\%} \times \text{AS Ratio})\Big)$$
  - Khoảng 80% tướng có `AS Ratio = Base AS`. Một số tướng đặc biệt (vd: Jhin, Senna) có tỷ lệ thấp hơn để không lạm dụng đồ tốc đánh.
  - **Hard Cap**: `2.50` đòn/giây (trừ kỹ năng phá trần như Jinx *Get Excited!*).
- **Cơ chế Windup vs Backswing (Kiting / Orb-walking)**:
  - Mỗi chu kỳ đánh gồm **Windup Time** (giơ vũ khí / tụ lực → phóng đạn hoặc gây sát thương ở thời điểm *release*) + **Backswing / Cooldown Time** (thời gian chờ còn lại trước khi bắt đầu đòn kế tiếp).
  - Nếu ra lệnh `move` / `stop` **trước** *release tick* → hủy đòn đánh, **không gây sát thương** và không mất chu kỳ.
  - Nếu ra lệnh `move` **sau** *release tick* → vẫn gây sát thương / đạn vẫn bay, đồng thời bỏ qua phần animation thừa (Kiting).
  - Thời điểm sẵn sàng đòn kế tiếp tính từ lúc **bắt đầu windup** (`nextAttackReadyTick = startTick + period`).

### 2.3. Điểm Hồi Kỹ năng (Ability Haste — AH)
Thay thế cho Cooldown Reduction (CDR) cũ để mỗi điểm AH luôn tăng **tuyến tính** tần suất tung chiêu:

$$\text{Actual CD} = \frac{\text{Base CD}}{1 + \text{Ability Haste} / 100} = \text{Base CD} \times \frac{100}{100 + \text{AH}}$$

| Ability Haste (AH) | Tương đương CDR cũ | Số kỹ năng tung thêm |
| :---: | :---: | :---: |
| `25` | `20%` | `+25%` |
| `50` | `33.3%` | `+50%` |
| `100` | `50%` | `+100%` (gấp đôi) |
| `150` | `60%` | `+150%` |

### 2.4. Tốc độ Di chuyển (Movement Speed) & Soft Caps
Tốc độ di chuyển không tăng/giảm vô hạn mà có **ngưỡng mềm (soft caps)**:

- **Ngưỡng trên (tăng tốc quá nhanh)**:
  - Nếu `415 < RawMS ≤ 490`: `FinalMS = RawMS × 0.8 + 83` (phần vượt 415 chỉ nhận 80%).
  - Nếu `RawMS > 490`: `FinalMS = RawMS × 0.5 + 230` (phần vượt 490 chỉ nhận 50%, cộng dồn với ngưỡng 415).
- **Ngưỡng dưới (Slow Floor — bị làm chậm quá nặng)**:
  - Nếu `RawMS < 220`: `FinalMS = 110 + RawMS × 0.5`
  - Ngăn hiệu ứng slow 99% đóng băng hoàn toàn tướng tại chỗ.

---

## 3. Công thức Tính Sát thương, Xuyên Giáp/Kháng Phép & Hồi phục

### 3.1. Ba loại Sát thương
1. **Physical Damage (Vật lý — màu cam/vàng)**: Bị giảm bởi **Armor (Giáp)**.
2. **Magic Damage (Phép — màu xanh dương/cyan)**: Bị giảm bởi **Magic Resistance (Kháng Phép)**.
3. **True Damage (Sát thương chuẩn — màu trắng)**: Bỏ qua Giáp, Kháng Phép và các hiệu ứng giảm sát thương thông thường (trừ bất tử/lá chắn).

### 3.2. Công thức Giảm Sát thương theo Giáp / Kháng Phép
- **Khi `R ≥ 0`**:
  $$\text{Multiplier} = \frac{100}{100 + R}$$
  - Mỗi **1 điểm Armor / MR** tăng đúng **`+1%` máu hiệu dụng (eHP)** đối với loại sát thương đó:
    $$\text{eHP} = \text{HP} \times \left(1 + \frac{R}{100}\right)$$
  - *Ví dụ*: `100` Giáp → nhân `0.50` (giảm 50% sát thương, eHP gấp 2 lần); `200` Giáp → nhân `0.333` (giảm 66.7%, eHP gấp 3 lần).
- **Khi `R < 0`** (chỉ xảy ra khi bị *Reduction* trừ xuống âm):
  $$\text{Multiplier} = 2 - \frac{100}{100 - R}$$
  - *Ví dụ*: `-25` Giáp → nhân `1.20` (nhận thêm 20% sát thương).

### 3.3. Thứ tự Tính Xuyên & Giảm Giáp/Kháng Phép (4 bước bắt buộc)
1. **Flat Reduction** (Giảm phẳng — *có thể đưa R < 0*, áp dụng cho mọi nguồn sát thương vào mục tiêu).
2. **Percentage Reduction** (Giảm % — vd: *Black Cleaver*, *Garen E*).
3. **Percentage Penetration** (Xuyên % — vd: *Lord Dominik's*, *Void Staff*).
4. **Flat Penetration / Lethality** (Xuyên phẳng / Sát lực — *không thể đưa R < 0*):
   $$\text{Armor Ignored} = \text{Lethality} \times \left(0.6 + 0.4 \times \frac{\text{Level}}{18}\right)$$

Công thức tổng quát (khi `R` sau bước 2 vẫn `≥ 0`):
$$R_{\text{eff}} = \max\Big(0,\ \big[(\text{Base} - \text{FlatRed}) \times (1 - \%\text{Red})\big] \times (1 - \%\text{Pen}) - \text{FlatPen}\Big)$$

### 3.4. Sơ đồ Pipeline Tính Sát thương Chuẩn
```mermaid
flowchart TD
    A["Raw Damage (Base + AD/AP scaling + On-hit)"] --> B{"Critical Strike?"}
    B -- "Có (175% mặc định, IE tăng thêm)" --> C["Nhân Crit Multiplier"]
    B -- "Không" --> D{"Modifier nguồn / mục tiêu"}
    C --> D
    D --> E["Exhaust (-35%), Garen W (-30%), Backdoor (-80%)"]
    E --> F{"Damage Type?"}
    F -- "True" --> H["Bỏ qua Armor/MR"]
    F -- "Physical / Magic" --> G["4 bước Reduction -> Pen -> Mitigation 100/(100+R)"]
    G --> I["Trừ Shield (Lá chắn) trước"]
    H --> I
    I --> J["Trừ HP thực tế"]
    J --> K["Ghi nhận Lifesteal / Omnivamp, Assist, Turret Aggro, Marks"]
```

### 3.5. Chí mạng, Lá chắn, Hút máu & Vết Thương Sâu
- **Critical Strike (Chí mạng)**: Mặc định gây **`175%`** sát thương vật lý (không phải 200%). *Infinity Edge* tăng thêm sát thương chí mạng.
- **Shield (Lá chắn)**: Hấp thụ sát thương **sau khi** đã giảm theo Armor/MR, và **trước khi** trừ HP.
- **Lifesteal (Hút máu)**: Chỉ hồi HP dựa trên **sát thương vật lý của đòn đánh thường** (và một số đòn kèm hiệu ứng on-hit).
- **Omnivamp (Hút máu toàn phần)**: Hồi HP từ **mọi loại sát thương** (đánh thường, kỹ năng, hiệu ứng trang bị), thường bị giảm tỷ lệ khi gây lên lính/quái rừng.
- **Grievous Wounds (Vết Thương Sâu)**: Giảm hiệu quả hồi máu/tái tạo máu nhận vào (**40%** — vd: *Ignite*, *Thornmail*).

---

## 4. Tài nguyên Tướng (Resources)

| Loại tài nguyên | Đặc điểm | Ví dụ tướng (`2D-LoL` / kế hoạch mở rộng) |
| :--- | :--- | :--- |
| **Mana (Năng lượng)** | Tăng theo cấp và trang bị; hồi chậm tự nhiên, tăng mạnh với **Blue Buff** | Ahri, Ezreal, Lux *(mở rộng: Darius, Yi, Jinx, Thresh)* |
| **Energy (Nội năng)** | Cố định `200`, hồi nhanh theo giây; hồi thêm qua nội tại kỹ năng | Lee Sin (*Flurry* hồi +20 Energy/đòn) |
| **None / Resourceless** | Không tốn tài nguyên khi tung chiêu, giới hạn bởi Cooldown | Garen |
| **Flow (Nhịp)** *(dự kiến)* | Tích khi di chuyển, đầy tạo lá chắn sát thương | Yasuo *(Phase 3 mở rộng)* |
| **Fury / Rage / Ammo** *(tham khảo)* | Tài nguyên chiến đấu đặc thù thay cho mana | Renekton, Tryndamere, Jhin, Graves |

---

## 5. Kinh tế, Vàng, Lính & Bảng XP Cấp 1–18

### 5.1. Nguồn Vàng & Giao dịch
| Hạng mục | LoL gốc | `2D-LoL` hiện tại |
| :--- | :--- | :--- |
| **Vàng khởi điểm** | `500g` | `500g` (`STARTING_GOLD`) |
| **Vàng tự động (Passive)** | `20.4g / 10s` (`~2.04g/s`, từ `1:05`) | `3g/s` (`PASSIVE_GOLD_PER_SEC`) |
| **Tỷ lệ bán trang bị** | **`70%`** giá mua | **`70%`** giá mua |
| **Hạ gục cơ bản (Base Kill)** | `300g` | `300g` |
| **Chiến công đầu (First Blood)** | `400g` (`+100g` bonus) | `400g` (`+100g` bonus) |
| **Quỹ Hỗ trợ (Assist Pool)** | **`50%`** giá trị mạng chia đều cho đồng minh hỗ trợ (vd: 50% × 400g = 200g cho First Blood) | `150g` phẳng mỗi assist |
| **Bounty / Shutdown** | Thưởng thêm khi hạ tướng đang chuỗi hạ gục hoặc farm vượt trội; giảm giá trị khi chết liên tiếp | *Chưa triển khai — gợi ý mở rộng* |
| **Giáp trụ (Turret Plating)** | 5 lớp giáp trên trụ ngoài trước phút `14:00`, mỗi lớp `120–125g` chia cho đồng minh gần trụ | *Chưa triển khai — gợi ý mở rộng* |

### 5.2. Lịch Ra Lính (Minion Wave Schedule) — LoL gốc
- **Wave đầu tiên**: Ra từ Nexus lúc **`0:30`** (`2D-LoL`: `0:20`, `WAVE_FIRST_TICK`).
- **Tần suất ra lính**:
  - `0:30 – 14:00`: mỗi **`30s`** (`2D-LoL`: cố định `28s`).
  - `14:00 – 30:00`: mỗi **`25s`**.
  - `30:00+`: mỗi **`20s`** (giảm 1 lính đánh xa).
- **Lính xe (Cannon / Siege Minion)**:
  - Từ wave 3 (`1:30`) đến `14:00`: mỗi **3 wave**.
  - `14:00 – 25:00`: mỗi **2 wave** (giảm 1 lính cận chiến).
  - `25:00+`: **mỗi wave**.
- **Lính siêu cấp (Super Minion)**: Thay lính xe khi nhà lính địch trên đường đó bị phá (2 con/wave nếu vỡ cả 3 nhà lính).

### 5.3. Vàng & Kinh nghiệm từ Lính
| Loại lính | Vàng cơ bản (LoL gốc) | XP đơn (LoL gốc) | `2D-LoL` (`GOLD` / `XP`) |
| :--- | :---: | :---: | :---: |
| **Melee (Cận chiến)** | `20g` (+0.2g/90s) | `~62–65 XP` | `21g` / `60 XP` |
| **Caster (Đánh xa)** | `14g` (+0.2g/90s) | `~29–31 XP` | `14g` / `32 XP` |
| **Cannon (Xe pháo)** | `50g+` (tăng theo thời gian) | `~92 XP` | `60g` / `95 XP` |
| **Super (Siêu cấp)** | `50g+` (tăng theo thời gian) | `~97 XP` | `60g` / `95 XP` |

> **Chia XP đồng đội**: Trong LoL gốc, nếu nhiều tướng đứng trong tầm nhận XP (`~1500u`; `2D-LoL`: `950u`), tổng XP pool được tăng thêm **`~30%`** rồi chia đều cho các tướng có mặt.

### 5.4. Bảng Kinh nghiệm (XP) Cấp 1 → 18 (Khớp chính xác `LEVEL_XP` trong `constants.ts`)

| Cấp | XP cần để lên cấp | Tổng XP tích lũy | Cấp | XP cần để lên cấp | Tổng XP tích lũy |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **1** | `0` | `0` | **10** | `1,080` | `6,120` |
| **2** | `280` | `280` | **11** | `1,180` | `7,300` |
| **3** | `380` | `660` | **12** | `1,280` | `8,580` |
| **4** | `480` | `1,140` | **13** | `1,380` | `9,960` |
| **5** | `580` | `1,720` | **14** | `1,480` | `11,440` |
| **6** | `680` | `2,400` | **15** | `1,580` | `13,020` |
| **7** | `780` | `3,180` | **16** | `1,680` | `14,700` |
| **8** | `880` | `4,060` | **17** | `1,780` | `16,480` |
| **9** | `980` | `5,040` | **18** | `1,880` | **`18,360`** |

*(Ghi chú: Từ cấp 2 trở đi, mỗi cấp cần thêm đúng `+100 XP` so với cấp trước đó.)*

---

## 6. Công trình, Turret Aggro & Chống Đẩy Lén (Backdoor)

- **Thứ tự mở khóa bất tử**: `Outer Turret` → `Inner Turret` → `Inhibitor Turret` → `Inhibitor` → `2 Nexus Turrets` → `Nexus`.
- **Thứ tự ưu tiên bắn của Trụ (`Turret Aggro`)**:
  1. **Đổi mục tiêu khẩn cấp**: Nếu một tướng địch gây sát thương (kể cả DoT/burn) lên tướng đồng minh **khi cả hai đều trong tầm trụ**, trụ chuyển mục tiêu sang kẻ tấn công ngay lập tức.
  2. **Giữ mục tiêu hiện tại**: Tiếp tục bắn cho đến khi mục tiêu chết, ra khỏi tầm hoặc trở nên *Untargetable*.
  3. **Khi mất mục tiêu**: Ưu tiên **lính địch gần nhất** → **tướng địch gần nhất**.
- **Sát thương cộng dồn (Turret Ramp)**: Mỗi phát bắn liên tiếp lên tướng địch tăng **`+40%`** sát thương (tối đa **`+120%`**).
- **Bảo vệ chống đẩy lén (`Reinforced Armor` / Backdoor Protection)**:
  - Giảm **`80%` MỌI sát thương nhận vào** (kể cả True Damage) nếu không có **lính đồng minh** hoặc Sứ Giả Khe Nứt trong vùng trụ.
  - Tự tắt ngay khi lính bước vào; sau khi con lính cuối chết/rời đi, hiệu ứng giảm 80% kích hoạt lại sau **`3 giây`** trễ.
  - *Lưu ý*: Pet/triệu hồi (hộp Shaco, Tibbers, lính Yorick, ụ Heimerdinger) **không** tắt được Reinforced Armor.

---

## 7. Rừng, Bùa & Mục tiêu Lớn

### 7.1. Lịch Spawn & Respawn Quái Rừng / Mục tiêu
| Quái / Mục tiêu | Spawn lần đầu (LoL gốc) | Respawn (LoL gốc) | `2D-LoL` (Spawn / Respawn) |
| :--- | :---: | :---: | :---: |
| **Blue Sentinel & Red Brambleback** | `1:30` | `5:00` (300s) | `0:25` / `1:15` |
| **Minor Camps (Wolves, Raptors)** | `1:30` | `2:15` (135s) | `0:25` / `1:15` |
| **Minor Camps (Gromp, Krugs)** | `1:45` | `2:15` (135s) | *(chưa tách riêng)* |
| **Voidgrubs (Sâu Hư Không)** | `8:00` | Không respawn (1 đợt) | *Gợi ý mở rộng* |
| **Rift Herald (Sứ Giả Khe Nứt)** | `15:00` | Không respawn | *Gợi ý mở rộng* |
| **Dragon (Rồng Nguyên Tố / Cổ Đại)** | `5:00` | `5:00` (300s) | `2:00` / `3:00` |
| **Baron Nashor** | `20:00` | `6:00` (360s) | `7:00` / `4:00` |

### 7.2. Tác dụng của Các Bùa Lớn
- **Blue Buff (*Crest of Insight*)**: Kéo dài **2:00** (chuyển cho kẻ hạ gục nếu bị tướng địch giết):
  - `+10 Ability Haste`
  - Hồi Mana/Energy phẳng + `1%` tối đa mỗi giây.
- **Red Buff (*Crest of Cinders*)**: Kéo dài **2:00** (chuyển cho kẻ hạ gục):
  - Đòn đánh thường gây **thiêu đốt True Damage** theo thời gian (scale theo cấp) + **làm chậm** (mạnh hơn cho tướng cận chiến).
  - Hồi máu khi ngoài giao tranh.
- **Elemental Dragons & Dragon Soul**:
  - *Infernal*: Tăng % AD/AP thích ứng.
  - *Mountain*: Tăng % Armor/MR.
  - *Ocean*: Hồi % máu đã mất theo thời gian.
  - *Cloud*: Tăng tốc độ di chuyển / giảm hiệu lực làm chậm / AH chiêu cuối.
  - *Dragon Soul*: Đội đầu tiên hạ **4 rồng** nhận nội tại bùa nguyên tố cực mạnh vĩnh viễn.
  - *(`2D-LoL` hiện tại: mỗi con rồng cộng `+6%` chỉ số & `+5` AH cho cả đội.)*
- **Baron Buff (*Hand of Baron*)**: Kéo dài **3:00** (`2D-LoL`: `2:30`):
  - Tăng lượng lớn AD & AP cho toàn đội còn sống.
  - **Empowered Recall**: Giảm thời gian Biến về xuống **`4 giây`** + tăng tốc độ chạy khi về tới tế đàn.
  - **Buff lính xung quanh**:
    - *Melee / Super*: Tăng tốc chạy, giảm mạnh sát thương nhận từ tướng.
    - *Caster*: Tăng tầm bắn, sát thương và tốc độ đạn.
    - *Cannon*: Tăng tầm bắn cực lớn (vượt ngoài tầm trụ!) và bắn nổ lan AoE.

---

## 8. Tầm nhìn, Bụi cỏ, Tàng hình, Biến về & Hồi sinh

### 8.1. Bán kính Tầm nhìn (Vision Radius)
| Nguồn tầm nhìn | LoL gốc | `2D-LoL` (`VISION_RADIUS`) |
| :--- | :---: | :---: |
| **Champion** | `~1,350` units | `950` units |
| **Turret** | `1,100` units | `820` units |
| **Stealth Ward (Vàng)** | `900` units | `650` units |
| **Control Ward (Tím / Mắt Kiểm Soát)** | `900` units (phát hiện tàng hình & bẫy) | *Gợi ý mở rộng* |
| **Farsight Alteration (Xanh)** | `500` units | *Gợi ý mở rộng* |
| **Minion** | `~850–1,200` units | `550` units |

### 8.2. Bụi cỏ (Brush) & Tàng hình (Stealth)
- **Bụi cỏ (Brush)**: Che khuất **một chiều** — đứng trong bụi nhìn ra ngoài bình thường, nhưng bên ngoài không nhìn vào trong trừ khi có mắt/đồng minh cùng bụi/True Sight.
  - Tấn công hoặc tung kỹ năng gây sát thương từ trong bụi làm **lộ diện** khoảng `1.5–3s` (`2D-LoL`: `45 ticks = 1.5s`).
- **Camouflage (Ngụy trang)** (vd: Evelynn, Twitch, Rengar): Ẩn trước tầm nhìn thường nhưng bị lộ khi lại gần tướng địch, trụ hoặc Control Ward.
- **Invisibility (Tàng hình thực thụ)** (vd: Akali, Shaco, Kha'Zix): Không bị lộ bởi khoảng cách; chỉ bị lộ bởi **True Sight** (Trụ, Control Ward, kỹ năng reveal như *Lee Sin E*).

### 8.3. Biến về (Recall) & Thời gian Hồi sinh (Death Timer)
- **Recall (`B`)**: LoL gốc `8s` (`4s` khi có Baron Buff). `2D-LoL` hiện dùng `6s` (`4s` khi có Baron). Bị hủy khi nhận sát thương trực tiếp (lưu ý: sát thương bị lá chắn hấp thụ hết thường không hủy).
- **Death Timer (LoL gốc)**:
  - Phụ thuộc vào **Cấp độ** (bắt đầu từ `~6s` ở cấp 1) và **Thời gian trận đấu**.
  - Sau phút **`30:00`**, tăng thêm **`+2%` mỗi phút** trôi qua.
  - **Trần tối đa (Hard Cap)**: `75s`.
  - *(`2D-LoL` hiện tại: `respawnTicksForLevel(level) = round((6 + level × 1.4) × TICK_RATE)`, từ ~7.4s ở cấp 1 đến ~31.2s ở cấp 18 cho nhịp nhanh.)*

---

## 9. Hệ thống Khống chế (CC, Tenacity & Slow Stacking)

### 9.1. Phân loại Hard CC & Soft CC
| Nhóm | Hiệu ứng | Ngắt Channel? | Bị giảm bởi Tenacity? |
| :--- | :--- | :---: | :---: |
| **Hard CC** | **Airborne** (Knockup / Knockback / Pull) | Có | **Không** |
| **Hard CC** | **Suppression** (Áp chế, khóa cả Flash/Smite) | Có | **Không** |
| **Hard CC** | **Stasis** (Zhonya — bất tử & bất động) | Có | **Không** |
| **Hard CC** | **Stun / Suspension** (Choáng) | Có | Có |
| **Hard CC** | **Forced Action** (Charm, Fear/Flee, Taunt) | Có | Có |
| **Hard CC** | **Silence / Polymorph** (Câm lặng / Biến hình) | Có | Có |
| **Hard CC** | **Sleep** *(Drowsy không chịu Tenacity)* | Có | Có *(sau khi ngủ)* |
| **Soft CC** | **Root / Snare** (Trói chân, vẫn đánh/cast chiêu không dash) | Không | Có |
| **Soft CC** | **Slow** (Làm chậm di chuyển) | Không | Có |
| **Soft CC** | **Cripple** (Giảm tốc độ đánh) | Không | Có |
| **Soft CC** | **Blind** (Đòn đánh thường bị hụt) | Không | Có |
| **Soft CC** | **Disarm** (Cấm đánh thường) | Không | Có |
| **Soft CC** | **Ground** (Cấm dash/blink/Flash) | Không | Có |
| **Soft CC** | **Nearsight** (Giảm tầm nhìn & tắt sight đồng đội) | Không | **Không** |

### 9.2. Công thức Tenacity & Slow Stacking
- **Tenacity cộng dồn theo phép nhân (Multiplicative)**:
  $$\text{Actual Duration} = \text{Base Duration} \times \prod (1 - \text{Tenacity}_i)$$
  - *Ví dụ*: Có 2 nguồn 30% Tenacity → `1 - (0.7 × 0.7) = 51%` tổng kháng hiệu ứng (không phải 60%).
- **Slow Stacking**:
  - **Không bao giờ cộng % thẳng.** Slow mạnh nhất có hiệu lực **100%**, các slow yếu hơn bị suy giảm mạnh (giữ nguyên giá trị max slow trên thực tế như `simulation.ts` đang làm với `Math.max`).

---

### 9.3. Va chạm và di chuyển trong bản 2D

Mỗi nhịp mô phỏng, game xét toàn bộ đoạn đường đạn đi được và sắp xếp theo thời điểm chạm mép vùng va chạm. Nếu hai mục tiêu bị chạm cùng lúc, mục tiêu có ID nhỏ hơn được xét trước. Tướng đang trong trạng thái ngưng đọng hoặc không thể bị chọn làm mục tiêu không cản đạn.

| Kỹ năng | Quy tắc va chạm |
| --- | --- |
| Lee Sin Q1, Ahri E, Ezreal Q, Jinx W, Thresh Q | Dừng ở tướng địch, lính địch hoặc quái đầu tiên. |
| Lux Q | Trói tối đa hai mục tiêu theo thứ tự chạm. |
| Ahri Q, Ezreal R, Yasuo Q3 | Xuyên tướng, lính và quái. Ahri Q có thể trúng lại một lần trên đường về. |
| Ezreal W | Xuyên lính và quái thường. Dừng ở tướng địch, mục tiêu lớn hoặc công trình địch có thể bị tấn công. |
| Jinx R | Chỉ nổ khi chạm tướng địch. Vụ nổ cũng gây sát thương lên lính địch và quái trong vùng. |
| Lux W | Tạo khiên cho tướng đồng minh trên cả hai lượt bay. |
| Tường Gió | Chặn đạn đối phương, kể cả đạn tự tìm mục tiêu và đạn đang bay về. Đạn trụ và tia Lux R đi xuyên qua. |

**Đi bộ và Ghosting.** Tướng, lính và quái tìm hướng đi vòng khi gặp đơn vị chắn đường. Ghost, Garen E, Master Yi R và nội tại Jinx cho phép tướng đi xuyên đơn vị. Tường địa hình vẫn cản đường và kỹ năng vẫn có thể trúng tướng.

**Lướt.** Ahri R, Yasuo E, Lee Sin Q2/W, Thresh Q2 và lồng đèn di chuyển qua nhiều nhịp. Hất tung và mê hoặc có thể ngắt lướt chủ động. Yasuo dùng Q trong lúc lướt sẽ đánh vòng tròn tại điểm đáp. Lệnh di chuyển mới được tính lại từ điểm đáp.

**Dịch chuyển tức thời.** Flash, Ezreal E và Yasuo R đổi vị trí trong một nhịp. Trói chân chặn việc bắt đầu lướt hoặc dịch chuyển. Lee Sin vẫn có thể tự tạo khiên bằng W khi bị trói.

Xem [quy tắc va chạm](packages/shared/src/collision.ts) và [các tình huống kiểm thử](packages/shared/test/collision.test.ts).

## 10. Đối chiếu với Codebase `2D-LoL` & Lộ trình Mở rộng

| Cơ chế LoL | File tham chiếu trong repo | Trạng thái hiện tại |
| :--- | :--- | :--- |
| Tick 30 Hz, Scale `8000×8000`, Grid `200×200` | [constants.ts](file:///E:/Projects/2D-LoL/packages/shared/src/constants.ts) | Đã khớp chuẩn 30 Hz & lưới chính xác |
| Damage Mitigation `100 / (100 + R)` & True Damage | [constants.ts](file:///E:/Projects/2D-LoL/packages/shared/src/constants.ts), [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Đã có; chưa có 4-step Pen/Lethality & negative R |
| Ability Haste `100 / (100 + AH)` | [constants.ts](file:///E:/Projects/2D-LoL/packages/shared/src/constants.ts) | Đã có (`computeCooldownTicks`) |
| Attack Windup cancel & Kiting | [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Đã có & đã có unit test (`lane-combat.test.ts`) |
| Bảng `LEVEL_XP` 1–18 (`18,360 XP`) | [constants.ts](file:///E:/Projects/2D-LoL/packages/shared/src/constants.ts) | Khớp 100% bảng chuẩn LoL |
| Stat Growth theo cấp | [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Đang dùng tuyến tính (có thể nâng lên công thức cong Riot) |
| Movement Speed Soft Caps (`415/490`, floor `220`) | [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Chưa áp soft cap |
| Backdoor Protection (`-80%` + trễ 3s) | [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Chưa thêm cho trụ trong chế độ 5v5 |
| Turret Aggro & Damage Ramp | [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Đã có ưu tiên aggro & ramp `+40%` (max `+120%`) |
| Vision / Bush Concealment & FoW Server-side | [riftMap.ts](file:///E:/Projects/2D-LoL/packages/shared/src/riftMap.ts), [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Đã có & đã lọc chặt trước khi gửi qua WebSocket |
| 6 Summoner Spells (`Flash/Ignite/Heal/Exhaust/Smite/Ghost`) | [constants.ts](file:///E:/Projects/2D-LoL/packages/shared/src/constants.ts), [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Đã đủ 6 phép + Grievous Wounds 40% trên Heal/Potion |
| Critical Strike `175%` | [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Đã có cơ bản `1.75×` |
| Shutdown Bounty, Turret Plating, Assist Pool 50% | [constants.ts](file:///E:/Projects/2D-LoL/packages/shared/src/constants.ts), [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Gợi ý ưu tiên cho bản cân bằng kinh tế tiếp theo |
| Tenacity & Suppression / Stasis / Ground | [types.ts](file:///E:/Projects/2D-LoL/packages/shared/src/types.ts), [simulation.ts](file:///E:/Projects/2D-LoL/packages/shared/src/simulation.ts) | Đã có Stun/Root/Silence/Slow/Charm/Airborne; bổ sung khi thêm Darius/Yi/Yasuo/Jinx/Thresh |

### Danh sách Ưu tiên Gợi ý Tiếp theo
1. **Combat math đầy đủ**: Thêm 4 bước Penetration/Lethality + Negative Resistance + Movement Speed soft caps (`415/490`, floor `220`) + `computeStatAtLevel()` phi tuyến trong `packages/shared/src/constants.ts`.
2. **Macro & Kinh tế**: Thêm **Backdoor Protection 80%** (trễ 3s), **Turret Plating** (5 lớp giáp), **Assist Pool 50%** và **Shutdown Bounty**.
3. **Trang bị & Sức bền**: Thêm **Recipe Combining** (mua thành phần tự trừ vàng khi lên đồ lớn), **Omnivamp**, **Mercury's Treads (Tenacity)**, **Guardian Angel**, **Zhonya/Stasis** và **Control Ward**.
4. **Mở rộng tướng lên 10 tướng** (xem thiết kế chi tiết trong [PLAN.md](file:///E:/Projects/2D-LoL/PLAN.md)): **Darius**, **Master Yi**, **Yasuo** *(cần `Wind Wall` chặn projectile & `Airborne`)*, **Jinx**, **Thresh**.
