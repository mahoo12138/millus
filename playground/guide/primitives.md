# 图元与子锚点

millus 内置 21 种工程语义图元，避免手写原始 SVG 坐标与重复画框。

## 支持的图元类别

| 类别 | `type` | 典型用途 |
| --- | --- | --- |
| 基础几何 | `rect`, `diamond`, `circle`, `ellipse`, `polygon`, `path`, `text`, `icon`, `badge` | 流程图节点、判定菱形、自由拓扑与状态徽章 |
| 容器与结构 | `group`, `window`, `card` | 分层架构、窗口框架与卡片，支持 `flex` / `grid` 自动排布 |
| 代码与数据 | `code-block`, `terminal`, `table`, `array` | 源码高亮、CLI 终端、内存布局表、可演进数组与单调栈 |
| 协议与系统 | `bitfield`, `sequence`, `cylinder`, `queue`, `callout` | 报文位域图、RPC 时序图、数据库柱体、消息队列与悬浮标注 |

## 子锚点（Sub-Anchor）寻址

复合图元会自动向路由系统暴露精细的内部锚点，连线与 `callout` 可以直接指向它们：

| 图元类型 | 子锚点命名格式 | 示例 |
| --- | --- | --- |
| `code-block` / `terminal` | `<id>.line_<1-based>` | `code1.line_2@right` |
| `table` | `<id>.cell_<row>_<col>` | `tbl.cell_0_1@left` |
| `array` | `<id>.item_<key>` | `stk.item_i2@right` |
| `bitfield` | `<id>.field_<0-based>` | `pkt.field_0@bottom` |
| `sequence` | `<id>.msg_<1-based>` | `seq.msg_2` |

## 实时示例：位域图、消息队列与复制时序

将鼠标悬停在下方任意节点或子锚点上，即可查看关联链路高亮：

<MillusDemo example="protocol" responsive="reflow" />

## 自动稳定连线 ID

连线省略 `id` 时，编译器会根据两端锚点自动生成确定性 ID `<fromAnchor>-><toAnchor>`（平行边自动追加 `#2`、`#3`）。增删其它连线不会导致已有连线 ID 错位，因此可在 `steps` 的 `update`、`focus`、`effects` 中安全引用，例如：

```json
{
  "connections": [
    { "from": "gateway@right", "to": "redis@left", "label": "GET sku:42" }
  ],
  "steps": [
    {
      "caption": "网关查询缓存",
      "effects": [{ "travel": "gateway->redis", "token": { "label": "MISS" } }]
    }
  ]
}
```
