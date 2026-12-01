---
description: 知识库分组角色、网页管理跳转与企业共享空间只读查看约定
sources:
  - src/main/enterprise/KnowledgeInspection.ts
  - src/main/enterprise/KnowledgeInspectionClient.ts
  - src/shared/data/types/knowledgeInspection.ts
  - src/renderer/pages/knowledge/components/KnowledgeInspectionDetail.tsx
  - src/main/enterprise/KnowledgeContentCommands.ts
  - src/main/enterprise/KnowledgeFileCommands.ts
  - src/renderer/pages/knowledge/hooks/useKnowledgeFileOperations.ts
  - src/renderer/pages/knowledge/components/KnowledgeFileOperations.tsx
  - src/main/enterprise/KnowledgeWebManagement.ts
  - src/main/enterprise/OrgKnowledgeService.ts
  - src/shared/ipc/schemas/enterpriseKnowledge.ts
  - src/shared/data/types/enterpriseKnowledge.ts
  - src/main/enterprise/JavaKnowledgeClient.ts
  - src/renderer/pages/knowledge/components/OrgKnowledgeDetail.tsx
  - src/renderer/pages/knowledge/components/KnowledgeSourceUpload.tsx
  - src/renderer/pages/knowledge/components/KnowledgeWebButton.tsx
---

# 知识库分组角色与网页管理

## 权限与入口

Java 和 Web 按每个公共库或个人库分享副本配置知识管理员分组。客户端只使用服务端 `editable` 判断内容维护权；`knowledgeRole` 和 `knowledgeRoleDescription` 传递角色，客户端按编码本地化展示；`spaceAdministrator` 仅兼容旧服务端。授权不会额外增加可读目录或问答范围，公共库仍需本人分组可见，分享库仍需实际所有者、成员或领取授权。

知识管理员可以上传文件、文件夹并删除库内全部内容，不限本人上传；该角色不获得整库修改、删除、策略、分享或授权配置权。本人分享保留已有本地预计算上传流程；其他可维护空间使用原生选择文件、文件夹，原件交给 Space 按本库策略解析。

个人库创建对所有企业角色一致。`management-java` 当前企业 OWNER/ADMIN 在公共分类看到“创建知识库”，在详情看到“网页管理”；普通成员不显示这些入口。没有“共享空间巡检”配置。

## 网页跳转配置

构建客户端时设置 `MAIN_VITE_ORG_WEB_BASE_URL` 为管理 Web 根地址，例如 `https://cowork.example.com/`。前后端分开部署时必须设置为实际前端地址；未设置时复用 `MAIN_VITE_ORG_SERVER_BASE_URL`。仅接受无用户名、密码、查询串和片段的 HTTP/HTTPS 地址，可包含部署子路径。

主进程重新核查有效会话及当前企业 OWNER/ADMIN。创建公共知识库与详情“网页管理”均凭源Token通过POST `/api/v1/client/auth/web-ticket`获取60秒一次性随机票据；校验返回的userId/tenantId、时效和身份租约后，打开固定`/client/callback#ticket=...`，网页管理追加`&target=<库UUID>`（客户端已按UUID格式校验，target是跳转目标非凭据）。票据只在主进程内存短暂保存，不经IPC返回渲染进程；源Token始终只发往当前认证服务，禁止重定向、缓存和自动重发，失败不降级为普通链接。

Web先清理地址栏，再匿名POST `/api/v1/auth/client-web/login`兑换独立Sa-Token会话（请求只提交ticket）。Java从共享Redis原子取出并删除票据，复核源Token仍有效、仍处于原企业、账号/企业/成员有效且仍为OWNER/ADMIN；为票据绑定的企业建立新会话，多企业账号无需重选。浏览器核对新身份后按fragment目标跳转：创建进入`/knowledge?clientUserId=...&clientTenantId=...&category=public&action=create`只打开创建表单，网页管理直达`/knowledge/{target}?clientUserId=...&clientTenantId=...&category=public`详情页，由页面既有身份核对与服务端实时鉴权控制访问。已有标签页会话需确认使用客户端账号，兑换拒绝保留原会话；未登录标签页自动兑换，其他标签页不受影响。

票据密钥采用SHA-256摘要，服务端记录源会话及身份仅在Redis保留60秒，不新增表或SQL迁移。过期、重复、撤权、退出或切企业后的票据拒绝兑换；兑换完成后Web与客户端各自切企业/退出，互不影响。回调页禁缓存、访问日志并使用no-referrer，票据和Token均不得进入运行日志、审计或埋点。一次性票据是短期持有凭据，不保证被转发后仍绑定原浏览器。

文件与文件夹上传继续使用客户端原件上传接口。先部署Java及Web（含回调页Nginx配置，Web须先于客户端支持ticket+target fragment），再发布构建了正确MAIN_VITE_ORG_WEB_BASE_URL的客户端；本说明不表示已部署或完成真实环境验收。

## 上传与结果核查

主进程逐文件流式调用 `/api/v1/client/knowledge/file/upload`，文件夹使用 `folder/add` 保留层级，每次写入前读取详情复核 `editable`，同时核对身份租约和返回归属。拒绝符号链接及超过100层的目录，服务端文件类型、大小和解析策略继续生效。

同一身份、企业、知识库只允许一个原件上传批次。取消文件选择不显示上传成功；上传响应只确认已受理，解析完成状态以目录为准。中途错误或未确认结果立即停止，可能已经写入的内容保留，刷新核查后再人工选择，禁止自动重传。切换账号、企业或撤权后，旧界面状态和迟到回调不得恢复权限。

## 客户端文件删除与重新解析

知识管理员可维护库内全部文件，不限上传人。单项与所选项统一通过 `enterprise.knowledge.mutate_files` 提交，操作为 `delete` 或 `reparse`；每批最多100个不同文件，超出时客户端分批提交。主进程固定同一身份租约，逐项重新读取知识库详情核验 `editable`，核查文件归库及恢复状态后才写入。角色标签、分类、企业管理身份和渲染进程传入参数不能替代服务端维护权限；原个人分享预计算上传继续使用原链路。

重新解析固定调用 POST `/api/v1/client/knowledge/file/reparse`，仅对保存原件且 `ready` / `failed` 的文件开放；目录、无原件、处理中和未知状态分别跳过，不递归目录、不触发整库重解析、不调用本地重新索引。页面操作前确认，文件菜单展示不满足条件的原因。删除确认说明云端内容及子项对所有用户失效、本机资料保留。

逐项结果区分已提交解析、已删除、跳过、明确失败、结果未确认和未发送。已提交仅代表受理，不能显示解析完成。明确10007/10008撤权与未确认写入立即停止后续项，保留先前成功结果；网络、超时及格式错误不自动重发。未确认结果锁住后续页面写入口，目录刷新失败不能解锁；成功刷新后由用户人工核查及重新选择，刷新不意味着旧写入回滚。

当前详情通过 `enterprise.knowledge.file_progress` 按需查询 GET `/api/v1/client/knowledge/file/progress`，以重复的 `fileIds` 参数分组，每组最多100项。返回文件集合必须属于本次查询，重复或异常进度拒绝。页面最多一个进度请求批次，正常间隔2秒，全部终态或读取失败后停止；手动刷新可继续核查。筛选导致已提交项离开当前列表时仍保留进度，只有服务端就绪才显示完成。进度、确认框和操作结果仅存在当前详情会话，切换身份、企业、权限或知识库后销毁，迟到结果不回填，不新增客户端数据表。企业全部共享空间管理查看保持只读。

定向回归：`KnowledgeFileCommands.test.ts` 覆盖绕过页面、撤权、跨库、超时及凭据获取时切号；`JavaKnowledgeFileOperations.test.ts` 和 `JavaClientResourceRoutes.test.ts` 覆盖协议归属与固定客户端路由；`useKnowledgeFileOperations.test.ts`、`OrgKnowledgeDetail.test.tsx` 覆盖未确认锁、筛选后进度、确认交互和旧会话丢弃。另运行 `OrgKnowledgeService.javaWrite.test.ts`、`useOrgKnowledgeResource.test.ts`、共享表格测试和 `OrgKnowledgeNavigation.test.tsx` 保证既有流程。

任务状态区以紧凑单行展示文件名、当前状态及刷新操作，单文件不重复显示提交记录和最终进度；完成后隐藏100%并允许关闭，处理中或未确认状态禁止关闭。多文件默认折叠详情，异常默认展开，错误与核查提示保持可见。关闭只清理当前页面的已结束展示状态，不取消服务端任务或解除维护权限限制；回归见 `KnowledgeFileOperations.test.tsx`。

## 其他既有验证

运行 `KnowledgeContentCommands.test.ts`、`KnowledgeWebManagement.test.ts`、`OrgKnowledgeService.javaWrite.test.ts`、`OrgKnowledgeDetail.test.tsx`、`OrgKnowledgeNavigation.test.tsx` 和 `useOrgKnowledge.test.ts`，核对上传归属、撤权、未知结果不重发、Web入口角色及URL凭据边界。

按仓库约定执行 `pnpm lint`、`pnpm mea:check`、`pnpm docs:check`，使用受控会话与本地文件，不连接业务服务。Java 的手工 SQL 升级、Web 配置界面及权限契约由后端 `docs/knowledge-space-administrators.md` 维护；此文档不表示已部署或完成真实环境验收。

## 企业全部共享空间只读查看

当前企业 OWNER/ADMIN 在「分享给我」增加「我收到的 / 企业全部」。全部范围通过独立 GET `/api/v1/client/knowledge/inspection/**` 分页读取当前企业未删除的非公共知识库，包括没有领取人的分享副本和未归类库。公共库仍使用公共分类，普通成员不显示范围切换。

详情以现有 DetailHeader、知识库表格和文件预览布局展示「文档内容 / 分享关系」，支持查看已启用目录、ready 正文及分块，并通过独立的 `/inspection/file/preview-url` 查看已保存原件的转换 PDF。正文是纯文本，超限有截断提示并支持分块分页。关系分别查询实际邀请、链接及领取人，分页展开；不展示分享码、密码、地址或已删除关系。真实邀请人/链接创建者缺失时不回填空间创建者，邀请只显示真实更新时间。链接次数耗尽仅限制新领取，不撤销既有领取，过期或吊销与实际授权分别展示。

`qaAuthorized` 按原有访问事实提示是否可问答；管理目录不加入普通 catalog、聊天选择器或搜索范围。此入口不提供原件下载、编辑、上传、删除、策略和分享写操作，不新增巡检配置或角色。其他既有页面入口保持原规则。

主进程 KnowledgeInspection 每次在线核验有效管理角色，以租约固定会话凭据；请求和失效回调都复核原身份，迟到失效响应不能清除新会话。渲染端单独维护范围和选中空间，身份/企业/角色或分类变化即清空，查询失败显示错误，异步旧结果不回填。

自动化回归：`KnowledgeInspection.test.ts`、`KnowledgeInspection.test.tsx`、`OrgKnowledgeNavigation.test.tsx`、`enterpriseKnowledge.test.ts`，同时验证普通目录和聊天选择范围。若 `pnpm test:main` 的预重建因正在使用的 SQLite 原生模块被锁失败，本组不依赖 SQLite，可直接使用 `pnpm exec vitest run --project main <测试路径>` 执行，不中断其他进程或改写用户数据。完整类型、格式和多语言检查沿用 `pnpm lint`。本次无客户端存储迁移、后端 SQL 或新增配置。

## 知识库角色

Java通过 `tb_knowledge_group_role` 保存逐库分组角色，`KnowledgeRoleEnum` 定义1=空间管理员（预留）、2=知识管理员、3=空间成员（由已有读取权限派生、不落库）。当前配置入口仅写入角色2；旧授权表增量尚未执行，后端直接创建最终角色表，不进行旧表迁移。客户端不提供角色配置，不根据角色推断写权限，所有内容操作继续使用服务端 `editable`。

主进程将 `knowledgeRole` 与 `knowledgeRoleDescription` 传到IPC；渲染端使用角色编码和i18n显示身份。未知编码不显示角色，旧服务端只有 `spaceAdministrator=true` 时兼容显示“知识管理员”，不能当作预留的空间管理员。OWNER/ADMIN及创建者原有 `manageable` 与知识库角色独立，不自动映射为1。角色不会扩大公共库、分享库的可读或问答范围。
