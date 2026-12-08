# Gallery 待选库（UI）

## 使用方式

1. 在已得到 AI 结果的模型卡片或左侧模型标签上点击“加入待选库”。优先使用现有“通过”分类挑选；人工审核或拒绝的模型也允许人工加入，原审核结果不会被更改。
2. 右侧常驻“Gallery 待选库”显示候选总数。工作区使用完整页面宽度，与模型列表、3D及详情平级展示。候选用小缩略图、两行名称和编号识别；点击候选直接切换中央模型，当前候选高亮，点击 × 移除。库内可搜索、分页，底部固定确认与上传占位。窄屏移至工作区下方，仍为页面内栏目。
3. 点击“确认最终名单”确认整个待选库，包含当前搜索和分页未显示的候选。增删候选、文件版本或已保存测评结果变化后，需要重新确认。
4. “上传 Gallery”保留按钮位置，目前禁用并明确提示未接入，不发送上传请求。

## 数据边界

- 浏览器 localStorage 独立键：`gen3d-gallery-shortlist-v1`。不写入评分、审核、校准记录或本地计时记录。
- 保存模型引用和确认状态，不复制模型文件。当前浏览器与站点内刷新可恢复；更换设备、浏览器、站点端口或清除网站数据不会共享此名单。
- 使用已有稳定文件名/模型 URL 标识，避免导入导致 LOCAL 编号重排后候选错位。
- 暂不可用的模型仍保留候选记录，待结果恢复或人工移除后才允许确认。
- 存储失败会明确报错，不伪装为保存成功；损坏记录不会自动覆盖。其他窗口更新会同步；操作前发现更新时提示重新检查名单。

## 未来上传接入

`src/galleryShortlist.ts` 导出 `GalleryUploadAdapter` 与 `galleryUploadAdapter`：

- `available: boolean`：服务未接入时必须为 false。
- `upload(request: GalleryUploadRequest): Promise<GalleryUploadResult>`。
- 请求包含版本、确认时间及模型列表。每项包含稳定 key、模型 ID/名称、文件名/URL、文件大小/修改时间、测评时间与当前审核分类。
- 当前默认适配器返回 `status: 'not-configured'`，没有网络调用。
- 返回 `status: 'completed'` 与实际 `uploadedKeys` 时，UI 显示实际数量并保留名单；异常显示失败并保留名单。

真正接入时需实现经过认证的服务端上传、稳定模型引用解析、幂等/重试及逐项失败结果，使用服务返回结果确认成功。当前没有新增后端路由、鉴权信息或虚假上传成功逻辑。

## 验证

- `npm run build`（包含 TypeScript、生产构建、私有页面排除检查）。
- `npx oxlint src/galleryShortlist.ts src/useGalleryShortlist.ts src/GalleryShortlistPanel.tsx src/App.tsx`。
- `scripts/verify-gallery-shortlist-ui.mjs`：隔离 DOM 中验证新增交互、持久化、确认失效、存储失败、多窗口更新、不可用模型与零审核数据写入。
- `scripts/verify-workspace-ui.mjs`：原有工作区回归；执行器使用测试替身，不进行真实 AI 调用。
- 两个 UI 脚本通过 `GEN3D_UI_TEST_RUNTIME` 指向测试环境的 `jsdom/lib/api.js`。

本次仅更新本地源代码与构建，未部署 Garden。已有私有本地控制页面排除规则保持生效。
