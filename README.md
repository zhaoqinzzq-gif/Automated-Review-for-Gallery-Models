# Gen3D Eval Control

3D 生成模型评测治理原型，当前包含：

- H 高精视觉、P 实时生产、通用视觉三张 Scorecard
- Evaluation Run 批次冻结与版本追溯
- Gate 硬门槛和生产可用性
- 产品线分榜、批次兼容性校验和资产诊断

```bash
npm install
npm run dev
```

当前使用 `src/data.ts` 中的演示数据，后续可替换为真实服务接口。
