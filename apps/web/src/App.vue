<script setup lang="ts">
// @ts-nocheck
import { onMounted } from 'vue';
import { api, clearApiToken, getApiToken, isApiConfigured, setApiToken } from './api';
import { checkLatestRelease, downloadAndInstallApk, isAndroidApp, updateConfig } from './update';

onMounted(() => {
const STORAGE_KEY = 'identityv-delivery-ledger-v1';
        const DEFAULT_RECORD_TIME = '00:00';
        const today = () => { const date = new Date(); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 10); };
        const uid = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const defaultState = {
          accounts: [{ id: 'main', name: '主号', dailyLimit: 5 }],
          activeAccountId: 'main',
          records: [
            { id: uid(), accountId: 'main', date: today(), time: DEFAULT_RECORD_TIME, nickname: '示例玩家', playerUid: '12345678', item: '记忆珍宝 × 1', echoes: 1316, status: 'pending', createdAt: Date.now() }
          ],
          contacts: []
        };
        let state = loadState();
        let editingId = null;
        let toastTimer = null;
        let remoteSyncTimer = null;
        let latestRelease = null;
        let pendingSnapshotUpload = false;

        const $ = (id) => document.getElementById(id);
        function loadState() {
          try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
            if (saved && Array.isArray(saved.accounts) && Array.isArray(saved.records)) return { ...saved, contacts: Array.isArray(saved.contacts) ? saved.contacts : [] };
          } catch (error) { console.warn('读取本地数据失败', error); }
          return defaultState;
        }
        function persist() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
        function setSyncStatus(text, online = false) {
          const element = $('syncStatus');
          if (!element) return;
          element.textContent = text;
          element.style.color = online ? '#b7f0d1' : '';
        }
        async function syncRemote(showSuccess = false) {
          if (!isApiConfigured) return;
          if (!getApiToken()) {
            setSyncStatus('等待访问密码');
            openModal('accessModal');
            return;
          }
          setSyncStatus('同步中…');
          try {
            const remoteAccounts = await api.listAccounts();
            if (remoteAccounts.length) {
              state.accounts = remoteAccounts;
              if (!state.accounts.some((item) => item.id === state.activeAccountId)) state.activeAccountId = state.accounts[0].id;
            }
            const [remoteContacts, remoteRecords] = await Promise.all([
              api.listContacts(),
              api.listRecords(account().id, selectedDate()),
            ]);
            state.contacts = remoteContacts;
            state.records = state.records.filter((item) => !(item.accountId === account().id && item.date === selectedDate())).concat(remoteRecords);
            persist();
            render();
            setSyncStatus(`云端在线 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`, true);
            if (showSuccess) showToast('D1 数据已同步');
          } catch (cause) {
            console.warn('D1 同步失败，继续使用本地缓存', cause);
            if (cause?.status === 401) {
              clearApiToken();
              setSyncStatus('密码无效');
              openModal('accessModal');
              showToast('访问密码无效，请重新粘贴');
              return;
            }
            setSyncStatus('云端不可达 · 本地缓存');
            if (showSuccess) showToast('D1 暂时无法连接，已继续使用本地数据');
          }
        }
        async function pushRemoteRecord(record) {
          if (!isApiConfigured) return;
          try {
            const remote = await api.createRecord({ accountId: record.accountId, date: record.date, time: record.time || DEFAULT_RECORD_TIME, nickname: record.nickname, playerUid: record.playerUid, item: record.item, echoes: record.echoes });
            Object.assign(record, remote);
            persist();
            render();
            setSyncStatus('已同步', true);
          } catch (cause) {
            console.warn('D1 保存失败，保留本地记录', cause);
            setSyncStatus('待重试');
            showToast('D1 保存失败，订单已保存在本地');
          }
        }
        async function updateRemoteRecord(record) {
          if (!isApiConfigured) return;
          try {
            await api.updateRecord(record.id, { time: record.time, nickname: record.nickname, playerUid: record.playerUid, item: record.item, echoes: record.echoes, status: record.status });
            setSyncStatus('已同步', true);
          } catch (cause) {
            console.warn('D1 修改失败，保留本地记录', cause);
            setSyncStatus('待重试');
            showToast(`D1 修改失败，当前修改已保存在本地（${cause?.message || '网络错误'}）`);
          }
        }
        function account() { return state.accounts.find((item) => item.id === state.activeAccountId) || state.accounts[0]; }
        function selectedDate() { return $('dateInput').value || today(); }
        function recordsForDate(date = selectedDate()) { return state.records.filter((item) => item.accountId === account().id && item.date === date); }
        function formatNumber(value) { return Number(value || 0).toLocaleString('zh-CN'); }
        function formatDate(date) {
          const parts = date.split('-');
          return `${parts[1]}月${parts[2]}日`;
        }
        function showToast(message) {
          $('toast').textContent = message;
          $('toast').classList.remove('hidden');
          clearTimeout(toastTimer);
          toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 2400);
        }
        async function checkForUpdate(showResult = true) {
          if (isApiConfigured && !getApiToken()) {
            if (showResult) openModal('accessModal');
            return;
          }
          if (!updateConfig.repository) {
            $('updateStatus').textContent = 'GitHub 仓库未配置';
            if (showResult) showToast('还没有配置 GitHub 仓库地址');
            return;
          }
          $('updateStatus').textContent = '检查中…';
          try {
            latestRelease = await checkLatestRelease();
            if (latestRelease) {
              $('updateStatus').textContent = `发现 ${latestRelease.tagName}`;
              $('checkUpdateBtn').textContent = latestRelease.apkUrl ? (isAndroidApp ? '下载并安装' : '下载 APK') : '打开 Release';
              showToast(`发现新版本 ${latestRelease.tagName}`);
            } else {
              $('updateStatus').textContent = `v${updateConfig.currentVersion} 已是最新`;
              $('checkUpdateBtn').textContent = '检查更新';
              if (showResult) showToast('当前已经是最新版本');
            }
          } catch (cause) {
            $('updateStatus').textContent = '更新检查失败';
            if (showResult) showToast('暂时无法检查 GitHub Releases');
            console.warn('GitHub Releases 检查失败', cause);
          }
        }
        function openModal(id) { $(id).classList.remove('hidden'); }
        function closeModal(id) { $(id).classList.add('hidden'); }
        function openAccessModal() {
          $('accessTokenInput').value = '';
          openModal('accessModal');
          setTimeout(() => $('accessTokenInput').focus(), 0);
        }
        function currentSnapshot() {
          return { accounts: state.accounts, records: state.records, contacts: state.contacts };
        }
        function normalizeSnapshot(imported) {
          if (!imported || !Array.isArray(imported.accounts) || !Array.isArray(imported.records) || !Array.isArray(imported.contacts)) throw new Error('数据格式不正确');
          const accounts = imported.accounts.map((item) => ({
            id: String(item.id || '').trim(),
            name: String(item.name || '').trim(),
            dailyLimit: Number(item.dailyLimit),
            createdAt: Number(item.createdAt) || Date.now(),
          }));
          if (!accounts.length || accounts.some((item) => !item.id || !item.name || !Number.isInteger(item.dailyLimit) || item.dailyLimit < 1)) throw new Error('账号数据不完整');
          if (new Set(accounts.map((item) => item.id)).size !== accounts.length) throw new Error('账号 ID 不能重复');
          const accountIds = new Set(accounts.map((item) => item.id));
          const records = imported.records.map((item) => ({
            id: String(item.id || '').trim(), accountId: String(item.accountId || '').trim(), date: String(item.date || '').trim(), time: String(item.time || DEFAULT_RECORD_TIME).trim(),
            nickname: String(item.nickname || '').trim(), playerUid: String(item.playerUid || '').trim(), item: String(item.item || '').trim(), echoes: Number(item.echoes),
            status: item.status === 'sent' ? 'sent' : 'pending', createdAt: Number(item.createdAt) || Date.now(),
          }));
          if (records.some((item) => !item.id || !accountIds.has(item.accountId) || !item.date || !item.nickname || !item.playerUid || !item.item || !Number.isFinite(item.echoes) || item.echoes < 0)) throw new Error('订单数据不完整，或引用了不存在的账号');
          if (new Set(records.map((item) => item.id)).size !== records.length) throw new Error('订单 ID 不能重复');
          const counts = {};
          records.forEach((item) => { const key = `${item.accountId}|${item.date}`; counts[key] = (counts[key] || 0) + 1; });
          Object.entries(counts).forEach(([key, count]) => {
            const accountItem = accounts.find((item) => item.id === key.split('|')[0]);
            if (accountItem && count > accountItem.dailyLimit) throw new Error(`账号「${accountItem.name}」有日期超过每日上限`);
          });
          const contacts = imported.contacts.map((item) => ({
            id: String(item.id || '').trim(), name: String(item.name || '').trim(), playerUid: String(item.playerUid || '').trim(),
            type: item.type === 'white' ? 'white' : 'black', createdAt: Number(item.createdAt) || Date.now(),
          }));
          if (contacts.some((item) => !item.id || !item.playerUid)) throw new Error('名单数据不完整');
          if (new Set(contacts.map((item) => item.id)).size !== contacts.length) throw new Error('名单 ID 不能重复');
          return { accounts, activeAccountId: accountIds.has(imported.activeAccountId) ? imported.activeAccountId : accounts[0].id, records, contacts };
        }
        async function replaceRemoteSnapshot(showSuccess = false) {
          if (!isApiConfigured) return;
          if (!getApiToken()) {
            pendingSnapshotUpload = true;
            openAccessModal();
            return;
          }
          setSyncStatus('正在覆盖云端…');
          try {
            await api.replaceSnapshot(currentSnapshot());
            pendingSnapshotUpload = false;
            setSyncStatus('云端在线 · 已覆盖', true);
            if (showSuccess) showToast('本地数据已覆盖到 D1');
          } catch (cause) {
            if (cause?.status === 401) {
              clearApiToken();
              openAccessModal();
              setSyncStatus('密码无效');
              showToast('访问密码无效，请重新粘贴');
              return;
            }
            setSyncStatus('云端不可达 · 本地已保存');
            if (showSuccess) showToast('云端暂时无法连接，数据已保存在本地');
          }
        }
        function escapeHtml(value) {
          return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
        }
        function fillAccountSelect() {
          $('accountSelect').innerHTML = state.accounts.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)} · 每日 ${item.dailyLimit} 单</option>`).join('');
          $('accountSelect').value = state.activeAccountId;
        }
        function render() {
          if (!state.accounts.length) state.accounts.push({ id: uid(), name: '主号', dailyLimit: 5 });
          if (!state.accounts.some((item) => item.id === state.activeAccountId)) state.activeAccountId = state.accounts[0].id;
          fillAccountSelect();
          const current = account();
          const currentRecords = recordsForDate();
          const search = $('searchInput').value.trim().toLowerCase();
          const filtered = currentRecords.filter((item) => [item.nickname, item.playerUid, item.item].join(' ').toLowerCase().includes(search));
          const sent = currentRecords.filter((item) => item.status === 'sent').length;
          const pending = currentRecords.length - sent;
          const echo = currentRecords.reduce((sum, item) => sum + Number(item.echoes || 0), 0);
          const month = selectedDate().slice(0, 7);
          const monthEcho = state.records.filter((item) => item.accountId === current.id && item.date.startsWith(month)).reduce((sum, item) => sum + Number(item.echoes || 0), 0);
          const itemCounts = currentRecords.reduce((result, item) => { const name = item.item || '未填写'; result[name] = (result[name] || 0) + 1; return result; }, {});
          const itemSummary = Object.entries(itemCounts).map(([name, count]) => `${name} ×${count}`).join('，') || '—';

          $('todayCount').textContent = `${currentRecords.length} / ${current.dailyLimit}`;
          $('todayEcho').textContent = formatNumber(echo);
          $('pendingCount').textContent = formatNumber(pending);
          $('monthEcho').textContent = formatNumber(monthEcho);
          $('recordHeading').textContent = `${formatDate(selectedDate())} 代送记录`;
          $('recordSubheading').textContent = `${current.name} · 每日最多 ${current.dailyLimit} 单`;
          $('meterTitle').textContent = selectedDate() === today() ? '今日进度' : `${formatDate(selectedDate())} 进度`;
          $('meterText').textContent = `已用 ${currentRecords.length} / ${current.dailyLimit} 单`;
          $('summaryDate').textContent = `${formatDate(selectedDate())} · ${current.name}`;
          $('summarySent').textContent = `${sent} 单`;
          $('summaryPending').textContent = `${pending} 单`;
          $('summaryEcho').textContent = `${formatNumber(echo)} 回声`;
          $('summaryRemain').textContent = `${Math.max(0, current.dailyLimit - currentRecords.length)} 单`;
          $('summaryItems').textContent = itemSummary;
          $('dots').innerHTML = Array.from({ length: current.dailyLimit }, (_, index) => {
            const record = currentRecords[index];
            const className = record ? (record.status === 'sent' ? 'dot sent' : 'dot filled') : 'dot';
            return `<span class="${className}" title="${record ? escapeHtml(record.nickname) : '空位'}"></span>`;
          }).join('');
          renderSchedule();
          $('recordList').innerHTML = filtered.length ? filtered.map(renderRecord).join('') : `<div class="empty"><strong>${search ? '没有匹配的记录' : '今天还没有代送记录'}</strong><span>${search ? '换个关键词试试' : '可以从右侧粘贴订单信息，或点击“添加代送”开始。'}</span></div>`;
          renderAccountList();
          renderContactList();
        }
        function renderSchedule() {
          const selected = selectedDate();
          const current = account();
          const base = new Date(`${selected}T12:00:00`);
          const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
          $('scheduleList').innerHTML = Array.from({ length: 7 }, (_, index) => {
            const date = new Date(base);
            date.setDate(base.getDate() + index - 3);
            const dateString = date.toISOString().slice(0, 10);
            const records = recordsForDate(dateString);
            const dots = Array.from({ length: current.dailyLimit }, (_, dotIndex) => {
              const record = records[dotIndex];
              return `<i class="${record ? (record.status === 'sent' ? 'sent' : 'filled') : ''}"></i>`;
            }).join('');
            return `<button class="schedule-row ${dateString === selected ? 'current' : ''}" data-schedule-date="${dateString}"><span class="schedule-date"><strong>${escapeHtml(formatDate(dateString))}</strong><small>周${weekdays[date.getDay()]}</small></span><span class="schedule-dots">${dots}</span><span class="schedule-remain">余 ${Math.max(0, current.dailyLimit - records.length)} 单</span></button>`;
          }).join('');
        }
        function renderRecord(item) {
          const status = item.status === 'sent' ? '<span class="pill sent">已送出</span>' : '<span class="pill pending">待送</span>';
          return `<article class="record-card">
            <div class="record-main"><div><div class="record-title"><strong>${escapeHtml(item.nickname)}</strong><span class="pill">UID ${escapeHtml(item.playerUid)}</span>${status}</div><div class="record-meta"><span>道具：<b>${escapeHtml(item.item)}</b></span></div></div><div class="record-echo">${formatNumber(item.echoes)} 回声</div></div>
            <div class="record-actions"><button class="button small" data-action="copy-uid" data-id="${item.id}">复制 UID</button><button class="button small" data-action="copy-name" data-id="${item.id}">复制昵称</button><button class="button small" data-action="copy-record" data-id="${item.id}">复制整单</button><button class="button small" data-action="toggle-status" data-id="${item.id}">${item.status === 'sent' ? '改为待送' : '标记已送'}</button><button class="button small" data-action="edit" data-id="${item.id}">修改</button><button class="button small danger" data-action="delete" data-id="${item.id}">删除</button></div>
          </article>`;
        }
        function renderAccountList() {
          $('accountList').innerHTML = state.accounts.map((item) => `<div class="account-row"><div><strong>${escapeHtml(item.name)}</strong><small>每日上限 ${item.dailyLimit} 单 · ${state.records.filter((record) => record.accountId === item.id).length} 条记录</small></div><button class="button small danger" data-account-delete="${item.id}" ${state.accounts.length === 1 || item.id === 'main' ? 'disabled' : ''}>删除</button></div>`).join('');
        }
        function renderContactList() {
          const contacts = Array.isArray(state.contacts) ? state.contacts : [];
          $('contactList').innerHTML = contacts.length ? contacts.map((item) => `<div class="contact-row"><div><strong>${escapeHtml(item.name || '未填写昵称')}</strong><span class="contact-type">${item.type === 'black' ? '黑名单' : '白名单'}</span><small>UID ${escapeHtml(item.playerUid)}</small></div><button class="button small danger" data-contact-delete="${item.id}">删除</button></div>`).join('') : '<div class="contact-empty">还没有名单记录</div>';
        }
        function resetQuickForm() {
          ['quickNickname', 'quickUid', 'quickItem', 'quickEcho', 'pasteInput'].forEach((id) => $(id).value = '');
        }
        function populateModal(item) {
          $('modalNickname').value = item?.nickname || '';
          $('modalUid').value = item?.playerUid || '';
          $('modalItem').value = item?.item || '';
          $('modalEcho').value = item?.echoes ?? '';
        }
        function getFormValues(prefix) {
          return { nickname: $(`${prefix}Nickname`).value.trim(), playerUid: $(`${prefix}Uid`).value.trim(), item: $(`${prefix}Item`).value.trim(), echoes: Number($(`${prefix}Echo`).value) };
        }
        function validate(values) {
          if (!values.nickname) return '请填写昵称';
          if (!values.playerUid) return '请填写 UID';
          if (!values.item) return '请填写代送道具';
          if (!Number.isFinite(values.echoes) || values.echoes < 0) return '回声金额需要是有效数字';
          return '';
        }
        function saveRecord(values, id = null) {
          const error = validate(values);
          if (error) { showToast(error); return false; }
          const current = account();
          const currentRecords = recordsForDate();
          const blocked = (state.contacts || []).some((item) => item.type === 'black' && item.playerUid === values.playerUid);
          if (!id && blocked) { showToast('该 UID 在黑名单中，不能新建订单'); return false; }
          if (!id && currentRecords.length >= current.dailyLimit) { showToast(`该账号 ${formatDate(selectedDate())} 已达到 ${current.dailyLimit} 单上限`); return false; }
          if (id) {
            const record = state.records.find((item) => item.id === id);
            if (record) { Object.assign(record, values); void updateRemoteRecord(record); }
            showToast('订单已修改');
          } else {
            const record = { id: uid(), accountId: current.id, date: selectedDate(), time: DEFAULT_RECORD_TIME, ...values, status: 'pending', createdAt: Date.now() };
            state.records.push(record);
            void pushRemoteRecord(record);
            showToast('订单已保存');
          }
          persist(); render(); return true;
        }
        function parsePastedText(text) {
          const source = text.replace(/\r/g, '');
          const lines = source.split('\n').map((line) => line.trim());
          const labelPattern = /^(?:日期|订单日期|下单日期|昵称|名字|玩家|名称|UID|ID|道具|礼包|物品|代送道具|代送|皮肤|回声|回響|echo|时间|時間)\s*(?:[：:=]\s*)?/i;
          const readLabelValue = (labels) => {
            const pattern = new RegExp(`^(?:${labels.join('|')})\\s*(?:[：:=]\\s*)?(.*)$`, 'i');
            for (let index = 0; index < lines.length; index += 1) {
              const match = lines[index].match(pattern);
              if (!match) continue;
              const direct = match[1].trim();
              if (direct) return direct;
              for (let next = index + 1; next < lines.length; next += 1) {
                if (lines[next] && !labelPattern.test(lines[next])) return lines[next];
              }
            }
            return '';
          };
          const toIsoDate = (year, month, day) => {
            const value = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
            if (value.getUTCFullYear() !== Number(year) || value.getUTCMonth() !== Number(month) - 1 || value.getUTCDate() !== Number(day)) return '';
            return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          };
          const parseDate = () => {
            const full = source.match(/(?:20\d{2})\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?/);
            const fullParts = full?.[0].match(/(20\d{2})\D+(\d{1,2})\D+(\d{1,2})/);
            if (fullParts) return toIsoDate(fullParts[1], fullParts[2], fullParts[3]);
            const short = source.match(/(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
            if (short) return toIsoDate(new Date().getFullYear(), short[1], short[2]);
            const shortNumeric = source.match(/(?<!\d)(\d{1,2})[\/.-](\d{1,2})(?!\d)/);
            if (shortNumeric) return toIsoDate(new Date().getFullYear(), shortNumeric[1], shortNumeric[2]);
            return '';
          };
          let parsed = { date: parseDate(), nickname: readLabelValue(['昵称', '名字', '玩家', '名称']), playerUid: readLabelValue(['UID', 'ID']), item: readLabelValue(['道具', '礼包', '物品', '代送道具', '皮肤']), echoes: readLabelValue(['回声', '回響', 'echo']) };
          if (!parsed.playerUid) { const match = source.match(/(?:UID|uid|ID|id)\s*[：:=]?\s*(\d{4,})/); if (match) parsed.playerUid = match[1]; }
          if (!parsed.echoes) { const match = source.match(/([\d,.]+)\s*(?:回声|回響|echo)/i); if (match) parsed.echoes = match[1]; }
          if (!parsed.nickname && source.trim() && !/^\d+$/.test(source.trim())) { const first = lines.find((line) => line && !labelPattern.test(line) && !/(回声|道具|礼包|echo)/i.test(line)); if (first && first.length < 40) parsed.nickname = first.replace(/^[：:：\s]+|[：:：\s]+$/g, ''); }
          if (!parsed.item) { const itemLine = lines.find((line) => line && line.length < 100 && !labelPattern.test(line) && /(礼包|道具|珍宝|时装|挂件|皮肤|蓝挂|紫皮)/i.test(line)); if (itemLine) parsed.item = itemLine; }
          parsed.item = parsed.item.replace(/^(?:道具|礼包|物品|代送道具|皮肤)\s*[：:：=]?\s*/i, '').trim();
          parsed.echoes = parsed.echoes.replace(/,/g, '').trim();
          return parsed;
        }

        $('dateInput').value = today();
        $('accountSelect').addEventListener('change', (event) => { state.activeAccountId = event.target.value; persist(); render(); void syncRemote(true); });
        $('dateInput').addEventListener('change', () => { render(); void syncRemote(true); });
        $('searchInput').addEventListener('input', render);
        $('prevDateBtn').addEventListener('click', () => changeDate(-1));
        $('nextDateBtn').addEventListener('click', () => changeDate(1));
        $('todayBtn').addEventListener('click', () => { $('dateInput').value = today(); render(); void syncRemote(true); });
        $('scheduleList').addEventListener('click', (event) => { const row = event.target.closest('[data-schedule-date]'); if (!row) return; $('dateInput').value = row.dataset.scheduleDate; render(); void syncRemote(true); });
        $('syncNowBtn').addEventListener('click', () => { void syncRemote(true); });
        $('checkUpdateBtn').addEventListener('click', async () => {
          if (isApiConfigured && !getApiToken()) { openAccessModal(); return; }
          if (!latestRelease) { await checkForUpdate(true); return; }
          if (isAndroidApp && latestRelease.apkUrl) {
            try {
              const result = await downloadAndInstallApk(latestRelease.apkUrl);
              showToast(result.needsPermission ? '请允许安装未知应用，然后再次点击更新' : '已开始下载，下载完成后会打开系统安装器');
            } catch (cause) {
              console.warn('APK 下载失败', cause);
              showToast('APK 下载失败，请打开 Release 页面手动下载');
            }
            return;
          }
          window.open(latestRelease.apkUrl || latestRelease.htmlUrl, '_blank');
        });
        function changeDate(offset) { const date = new Date(`${selectedDate()}T12:00:00`); date.setDate(date.getDate() + offset); $('dateInput').value = date.toISOString().slice(0, 10); render(); void syncRemote(true); }
        $('addRecordBtn').addEventListener('click', () => { editingId = null; $('recordModalTitle').textContent = '添加代送'; populateModal(); openModal('recordModal'); });
        $('quickSaveBtn').addEventListener('click', () => { if (saveRecord(getFormValues('quick'))) resetQuickForm(); });
        $('modalSaveBtn').addEventListener('click', () => { if (saveRecord(getFormValues('modal'), editingId)) closeModal('recordModal'); });
        $('parseBtn').addEventListener('click', () => {
          const parsed = parsePastedText($('pasteInput').value);
          $('quickNickname').value = parsed.nickname || $('quickNickname').value;
          $('quickUid').value = parsed.playerUid || $('quickUid').value;
          $('quickItem').value = parsed.item || $('quickItem').value;
          $('quickEcho').value = parsed.echoes || $('quickEcho').value;
          const count = Object.values(parsed).filter(Boolean).length;
          if (parsed.date) {
            $('dateInput').value = parsed.date;
            render();
            void syncRemote(false);
          }
          showToast(count ? `已识别 ${count} 项信息${parsed.date ? `，已归类到 ${formatDate(parsed.date)}` : ''}，请确认后保存` : '没有识别到字段，请按提示填写');
        });
        $('recordList').addEventListener('click', async (event) => {
          const button = event.target.closest('[data-action]'); if (!button) return;
          const record = state.records.find((item) => item.id === button.dataset.id); if (!record) return;
          const action = button.dataset.action;
          if (action === 'delete') { if (confirm(`确定删除「${record.nickname}」这单吗？`)) { state.records = state.records.filter((item) => item.id !== record.id); persist(); render(); if (isApiConfigured) void api.deleteRecord(record.id).catch((cause) => { console.warn('D1 删除失败', cause); showToast('D1 删除失败，请稍后同步'); }); showToast('订单已删除'); } }
          if (action === 'toggle-status') { record.status = record.status === 'sent' ? 'pending' : 'sent'; persist(); render(); if (isApiConfigured) void updateRemoteRecord(record); showToast(record.status === 'sent' ? '已标记为送出' : '已改为待送'); }
          if (action === 'edit') { editingId = record.id; $('recordModalTitle').textContent = '修改代送'; populateModal(record); openModal('recordModal'); }
          if (action === 'copy-uid') copyText(record.playerUid, 'UID 已复制');
          if (action === 'copy-name') copyText(record.nickname, '昵称已复制');
          if (action === 'copy-record') copyText(formatRecordText(record), '整单信息已复制');
        });
        async function copyText(text, message) { try { await navigator.clipboard.writeText(text); } catch { const area = document.createElement('textarea'); area.value = text; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove(); } showToast(message); }
        function formatRecordText(record) { return `昵称：${record.nickname}\nUID：${record.playerUid}\n代送道具：${record.item}\n回声：${record.echoes}`; }
        $('copyDayBtn').addEventListener('click', () => {
          const records = recordsForDate();
          if (!records.length) return showToast('当前日期还没有订单');
          const text = [`${formatDate(selectedDate())} ${account().name} 代送记录`, ...records.map((record, index) => `${index + 1}. ${record.nickname}（UID：${record.playerUid}）｜${record.item}｜${record.echoes} 回声｜${record.status === 'sent' ? '已送' : '待送'}`)].join('\n');
          copyText(text, '本日文案已复制');
        });
        $('manageAccountsBtn').addEventListener('click', () => { $('newAccountName').value = ''; $('newAccountLimit').value = '5'; renderAccountList(); openModal('accountModal'); });
        $('addAccountBtn').addEventListener('click', async () => { const name = $('newAccountName').value.trim(); const dailyLimit = Number($('newAccountLimit').value); if (!name) return showToast('请填写账号名称'); if (!Number.isInteger(dailyLimit) || dailyLimit < 1) return showToast('每日上限需要是正整数'); const localAccount = { id: uid(), name, dailyLimit, createdAt: Date.now() }; state.accounts.push(localAccount); state.activeAccountId = localAccount.id; persist(); render(); renderAccountList(); $('newAccountName').value = ''; showToast('账号已添加'); if (isApiConfigured) { try { const remote = await api.createAccount({ name, dailyLimit }); Object.assign(localAccount, remote); state.activeAccountId = remote.id; persist(); render(); } catch (cause) { console.warn('D1 账号创建失败', cause); showToast('账号已保存在本地，D1 创建失败'); } } });
        $('accountList').addEventListener('click', (event) => { const button = event.target.closest('[data-account-delete]'); if (!button || button.disabled) return; const id = button.dataset.accountDelete; if (state.accounts.length === 1) return; const target = state.accounts.find((item) => item.id === id); if (confirm(`删除账号「${target.name}」及其所有记录吗？`)) { state.accounts = state.accounts.filter((item) => item.id !== id); state.records = state.records.filter((item) => item.accountId !== id); if (state.activeAccountId === id) state.activeAccountId = state.accounts[0].id; persist(); render(); renderAccountList(); if (isApiConfigured) void api.deleteAccount(id).catch((cause) => { console.warn('D1 账号删除失败', cause); showToast('D1 账号删除失败，请稍后同步'); }); showToast('账号已删除'); } });
        $('addContactBtn').addEventListener('click', async () => { const name = $('newContactName').value.trim(); const playerUid = $('newContactUid').value.trim(); const type = $('newContactType').value; if (!playerUid) return showToast('请填写名单 UID'); if ((state.contacts || []).some((item) => item.playerUid === playerUid && item.type === type)) return showToast('该 UID 已在名单中'); state.contacts = state.contacts || []; const localContact = { id: uid(), name, playerUid, type, createdAt: Date.now() }; state.contacts.unshift(localContact); persist(); render(); $('newContactName').value = ''; $('newContactUid').value = ''; showToast('名单已添加'); if (isApiConfigured) { try { const remote = await api.createContact({ name, playerUid, type }); Object.assign(localContact, remote); persist(); render(); } catch (cause) { console.warn('D1 名单创建失败', cause); showToast('名单已保存在本地，D1 创建失败'); } } });
        $('contactList').addEventListener('click', (event) => { const button = event.target.closest('[data-contact-delete]'); if (!button) return; state.contacts = (state.contacts || []).filter((item) => item.id !== button.dataset.contactDelete); persist(); render(); if (isApiConfigured) void api.deleteContact(button.dataset.contactDelete).catch((cause) => { console.warn('D1 名单删除失败', cause); showToast('D1 名单删除失败，请稍后同步'); }); showToast('名单记录已删除'); });
        document.addEventListener('click', (event) => { const button = event.target.closest('[data-close-modal]'); if (button) closeModal(button.dataset.closeModal); if (event.target.classList.contains('modal-backdrop')) closeModal(event.target.id); });
        $('accessTokenSaveBtn').addEventListener('click', () => {
          const token = $('accessTokenInput').value.trim();
          if (token.length < 32) return showToast('访问密码长度不够，请完整粘贴');
          setApiToken(token);
          closeModal('accessModal');
          setSyncStatus('已配置密码');
          if (pendingSnapshotUpload) void replaceRemoteSnapshot(true);
          else void syncRemote(true);
          if (updateConfig.repository) void checkForUpdate(false);
        });
        $('dataTransferBtn').addEventListener('click', () => {
          $('dataTransferInput').value = JSON.stringify(currentSnapshot(), null, 2);
          openModal('dataTransferModal');
          setTimeout(() => $('dataTransferInput').focus(), 0);
        });
        $('copyDataBtn').addEventListener('click', () => copyText($('dataTransferInput').value, '数据 JSON 已复制'));
        $('pasteDataBtn').addEventListener('click', async () => {
          try { $('dataTransferInput').value = await navigator.clipboard.readText(); showToast('已从剪贴板粘贴'); }
          catch { showToast('无法读取剪贴板，请手动粘贴'); }
        });
        $('applyDataBtn').addEventListener('click', () => {
          try {
            state = normalizeSnapshot(JSON.parse($('dataTransferInput').value));
            persist();
            render();
            closeModal('dataTransferModal');
            showToast('数据已应用到本机，正在覆盖 D1');
            pendingSnapshotUpload = true;
            void replaceRemoteSnapshot(true);
          } catch (cause) {
            showToast(`数据未应用：${cause?.message || 'JSON 格式不正确'}`);
          }
        });
        if (isApiConfigured) {
          $('syncNowBtn').classList.remove('hidden');
          setSyncStatus('D1 已配置');
          void syncRemote(false);
          remoteSyncTimer = setInterval(() => { void syncRemote(false); }, 30000);
        }
        if (updateConfig.repository) void checkForUpdate(false);
        render();
});
</script>

<template>
<div class="app-shell">
      <header class="topbar">
        <div class="topbar-inner">
          <div class="top-statuses" aria-live="polite">
            <span id="syncStatus" class="sync-status">本地模式</span>
            <span id="updateStatus" class="sync-status">版本未检查</span>
          </div>
          <div class="top-actions">
            <button id="manageAccountsBtn" class="button">管理账号</button>
            <button id="dataTransferBtn" class="button">编辑 / 导入导出数据</button>
          </div>
        </div>
      </header>

      <main class="content">
        <section class="toolbar">
          <div class="toolbar-group">
            <span class="label">当前账号</span>
            <select id="accountSelect" class="account-select" aria-label="当前账号"></select>
            <button id="prevDateBtn" class="button small" aria-label="前一天">‹</button>
            <input id="dateInput" class="date-control" type="date" aria-label="记录日期" />
            <button id="nextDateBtn" class="button small" aria-label="后一天">›</button>
          </div>
          <div class="toolbar-group">
            <button id="syncNowBtn" class="button small hidden">同步</button>
            <button id="checkUpdateBtn" class="button small">检查更新</button>
            <button id="todayBtn" class="button small">回到今天</button>
            <button id="addRecordBtn" class="button primary">＋ 添加代送</button>
          </div>
        </section>

        <section class="overview" aria-label="数据概览">
          <div class="stat-card"><div class="stat-label">今日代送</div><div id="todayCount" class="stat-value">0 / 5</div><div class="stat-help">当前账号的每日额度</div></div>
          <div class="stat-card"><div class="stat-label">今日回声</div><div id="todayEcho" class="stat-value">0</div><div class="stat-help">已记录的代送回声</div></div>
          <div class="stat-card"><div class="stat-label">待送订单</div><div id="pendingCount" class="stat-value">0</div><div class="stat-help">点击订单可标记已送</div></div>
          <div class="stat-card"><div class="stat-label">本月回声</div><div id="monthEcho" class="stat-value">0</div><div class="stat-help">当前账号的本月合计</div></div>
        </section>

        <div class="layout">
          <section class="panel">
            <div class="panel-heading">
              <div><h2 id="recordHeading">今日记录</h2><p id="recordSubheading">按日期查看代送订单</p></div>
              <div class="heading-actions"><div class="search"><span>⌕</span><input id="searchInput" type="search" placeholder="搜索昵称、UID、道具" /></div><button id="copyDayBtn" class="button small">复制本日文案</button></div>
            </div>
            <div class="day-meter">
              <div class="meter-top"><strong id="meterTitle">今日进度</strong><span id="meterText">已用 0 / 5 单</span></div>
              <div id="dots" class="dots" aria-label="每日代送进度"></div>
            </div>
            <div id="scheduleList" class="schedule-list" aria-label="最近七天排期"></div>
            <div id="recordList" class="record-list"></div>
          </section>

          <aside>
            <section class="panel">
              <div class="panel-heading"><div><h2>快速录入</h2><p>支持粘贴整段订单信息自动识别</p></div></div>
              <div class="quick-form">
                <div class="paste-box">
                  <textarea id="pasteInput" placeholder="例如：\n日期：2026-12-29\n皮肤：\n紫皮渔女-引梦人+蓝挂-入梦之刃\n昵称：小夜\nUID：12345678\n回声：1316"></textarea>
                  <div class="paste-actions"><span class="hint">识别日期、UID、昵称、道具和回声</span><button id="parseBtn" class="button small">自动识别</button></div>
                </div>
                <div class="field-row">
                  <div class="field"><label for="quickNickname">昵称</label><input id="quickNickname" placeholder="对方昵称" /></div>
                  <div class="field"><label for="quickUid">UID</label><input id="quickUid" inputmode="numeric" placeholder="游戏 UID" /></div>
                </div>
                <div class="field-row">
                  <div class="field"><label for="quickItem">代送道具</label><input id="quickItem" placeholder="如：渔女礼包" /></div>
                  <div class="field"><label for="quickEcho">回声金额</label><input id="quickEcho" inputmode="decimal" placeholder="如：1316" /></div>
                </div>
                <button id="quickSaveBtn" class="button primary">保存这单</button>
              </div>
            </section>

            <section class="panel">
              <div class="panel-heading"><div><h2>小结</h2><p id="summaryDate">当前日期</p></div></div>
              <div class="summary-list">
                <div class="summary-row"><span>已完成</span><strong id="summarySent">0 单</strong></div>
                <div class="summary-row"><span>待送</span><strong id="summaryPending">0 单</strong></div>
                <div class="summary-row"><span>回声合计</span><strong id="summaryEcho">0</strong></div>
                <div class="summary-row"><span>剩余额度</span><strong id="summaryRemain">5 单</strong></div>
                <div class="summary-row"><span>道具统计</span><strong id="summaryItems">—</strong></div>
              </div>
            </section>

            <section class="panel">
              <div class="panel-heading"><div><h2>黑白名单</h2><p>黑名单 UID 不能新建订单，白名单用于标记常用玩家</p></div></div>
              <div class="quick-form">
                <div class="field-row"><div class="field"><label for="newContactName">昵称（可选）</label><input id="newContactName" placeholder="玩家昵称" /></div><div class="field"><label for="newContactUid">UID</label><input id="newContactUid" inputmode="numeric" placeholder="游戏 UID" /></div></div>
                <div class="field-row"><div class="field"><label for="newContactType">名单类型</label><select id="newContactType"><option value="black">黑名单</option><option value="white">白名单</option></select></div><div class="field"><label>&nbsp;</label><button id="addContactBtn" class="button">加入名单</button></div></div>
                <div id="contactList" class="contact-list"></div>
              </div>
            </section>
          </aside>
        </div>
      </main>
    </div>

    <div id="recordModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="recordModalTitle">
      <div class="modal">
        <div class="modal-heading"><div><h2 id="recordModalTitle">添加代送</h2><p>一单对应一位玩家和一种道具</p></div><button class="button small" data-close-modal="recordModal">关闭</button></div>
        <div class="quick-form">
          <div class="field-row">
            <div class="field"><label for="modalNickname">昵称</label><input id="modalNickname" required placeholder="对方昵称" /></div>
            <div class="field"><label for="modalUid">UID</label><input id="modalUid" required inputmode="numeric" placeholder="游戏 UID" /></div>
          </div>
          <div class="field-row">
            <div class="field"><label for="modalItem">代送道具</label><input id="modalItem" required placeholder="如：渔女礼包" /></div>
            <div class="field"><label for="modalEcho">回声金额</label><input id="modalEcho" required inputmode="decimal" placeholder="如：1316" /></div>
          </div>
        </div>
        <div class="modal-footer"><button class="button" data-close-modal="recordModal">取消</button><button id="modalSaveBtn" class="button primary">保存订单</button></div>
      </div>
    </div>

    <div id="accountModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="accountModalTitle">
      <div class="modal">
        <div class="modal-heading"><div><h2 id="accountModalTitle">管理账号</h2><p>不同账号分别计算每日 5 单额度</p></div><button class="button small" data-close-modal="accountModal">关闭</button></div>
        <div class="field-row">
          <div class="field"><label for="newAccountName">新账号名称</label><input id="newAccountName" placeholder="如：主号、备用号" /></div>
          <div class="field"><label for="newAccountLimit">每日上限</label><input id="newAccountLimit" type="number" min="1" max="99" value="5" /></div>
        </div>
        <div class="modal-footer"><button id="addAccountBtn" class="button primary">添加账号</button></div>
        <div id="accountList" class="account-list"></div>
      </div>
    </div>

    <div id="accessModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="accessModalTitle">
      <div class="modal access-modal">
        <div class="modal-heading"><div><h2 id="accessModalTitle">输入访问密码</h2><p>首次使用需要粘贴 Cloudflare 数据访问密码，保存后本机不会再次询问。</p></div></div>
        <div class="field"><label for="accessTokenInput">访问密码</label><input id="accessTokenInput" type="password" autocomplete="off" placeholder="请完整粘贴长密码" /></div>
        <div class="modal-footer"><button id="accessTokenSaveBtn" class="button primary">保存并连接</button></div>
      </div>
    </div>

    <div id="dataTransferModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="dataTransferModalTitle">
      <div class="modal data-modal">
        <div class="modal-heading"><div><h2 id="dataTransferModalTitle">编辑 / 导入导出数据</h2><p>可以直接编辑 JSON，完成后会先保存本机，再覆盖 Cloudflare D1 中的全部账本数据。</p></div><button class="button small" data-close-modal="dataTransferModal">关闭</button></div>
        <div class="field"><label for="dataTransferInput">账本 JSON</label><textarea id="dataTransferInput" class="data-transfer-input" spellcheck="false"></textarea></div>
        <div class="modal-footer"><button id="pasteDataBtn" class="button">从剪贴板粘贴</button><button id="copyDataBtn" class="button">复制当前 JSON</button><button id="applyDataBtn" class="button primary">完成并覆盖云端</button></div>
      </div>
    </div>

    <div id="toast" class="toast hidden"></div>
</template>
