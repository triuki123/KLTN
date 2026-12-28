(() => {
  const root = document.querySelector('#app');
  if (!root || document.body.dataset.page !== 'orders') return;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const money = value => `${Number(value || 0).toLocaleString('vi-VN')}đ`;

  const request = async (url, options = {}) => {
    const response = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      ...options
    });
    const body = await response.json();
    if (!response.ok || body.success === false) {
      throw new Error(body.message || 'Không thể xử lý yêu cầu');
    }
    return body.data;
  };

  const statuses = {
    PENDING: { label: 'Chờ xác nhận', cls: 'is-pending', group: 'ACTIVE' },
    CONFIRMED: { label: 'Đã xác nhận', cls: 'is-confirmed', group: 'ACTIVE' },
    PREPARING: { label: 'Đang chuẩn bị', cls: 'is-shipping', group: 'ACTIVE' },
    SHIPPING: { label: 'Đang giao hàng', cls: 'is-shipping', group: 'SHIPPING' },
    COMPLETED: { label: 'Giao thành công', cls: 'is-done', group: 'COMPLETED' },
    CANCELLED: { label: 'Đã hủy', cls: 'is-cancelled', group: 'CANCELLED' }
  };

  let BANKS = [
    { bin: 'VCB', name: 'Vietcombank' },
    { bin: 'MB', name: 'MB Bank' },
    { bin: 'TCB', name: 'Techcombank' }
  ];

  const paymentBadge = (status, refundStatus) => {
    const ref = String(refundStatus || 'NONE').toUpperCase();
    if (status === 'REFUNDED' || ref === 'COMPLETED') return '<span class="order-pay-badge is-refunded">✓ Đã hoàn tiền</span>';
    if (ref === 'REQUESTED') return '<span class="order-pay-badge is-refund-pending">⏳ Chờ hoàn tiền</span>';
    if (status === 'PAID') return '<span class="order-pay-badge is-paid">✓ Đã thanh toán</span>';
    return '<span class="order-pay-badge is-unpaid">Chưa thanh toán</span>';
  };

  const refundBannerMarkup = order => {
    const ref = String(order.refund_status || 'NONE').toUpperCase();
    if (ref === 'REQUESTED') {
      return `
        <div class="order-refund-banner is-pending">
          <span class="refund-banner-icon">⏳</span>
          <div>
            <b>Đang chờ quản trị viên hoàn tiền (${money(order.total_amount)})</b>
            <p>Tài khoản nhận: <b>${esc(order.refund_bank_name || order.refund_bank_bin || '')} · ${esc(order.refund_account_no || '')}</b> (${esc(order.refund_account_name || '')})</p>
            ${order.refund_reason ? `<p>Lý do: ${esc(order.refund_reason)}</p>` : ''}
          </div>
        </div>
      `;
    }
    if (ref === 'COMPLETED') {
      const receiptMarkup = order.refund_receipt_url
        ? `<div class="refund-receipt-row"><a href="${esc(order.refund_receipt_url)}" target="_blank" rel="noopener" class="refund-receipt-chip"><img src="${esc(order.refund_receipt_url)}" alt="Biên lai hoàn tiền"><span>🧾 Xem biên lai chuyển tiền ↗</span></a></div>`
        : '';
      return `
        <div class="order-refund-banner is-done">
          <span class="refund-banner-icon">✓</span>
          <div>
            <b>Đã hoàn tiền thành công (${money(order.total_amount)})</b>
            ${order.refund_account_no ? `<p>Chuyển về: <b>${esc(order.refund_bank_name || '')} · ${esc(order.refund_account_no || '')}</b> (${esc(order.refund_account_name || '')})</p>` : ''}
            ${order.refund_note ? `<p>Ghi chú: ${esc(order.refund_note)}</p>` : ''}
            ${receiptMarkup}
          </div>
        </div>
      `;
    }
    if (ref === 'REJECTED') {
      return `
        <div class="order-refund-banner is-rejected">
          <span class="refund-banner-icon">!</span>
          <div>
            <b>Yêu cầu đổi trả / hoàn tiền chưa được duyệt</b>
            <p>Lý do từ Trạm Sách: ${esc(order.refund_note || 'Không đạt điều kiện đổi trả')}</p>
          </div>
        </div>
      `;
    }
    return '';
  };

  const cover = item => item.cover_url
    ? `<img class="customer-order-cover" src="${esc(item.cover_url)}" alt="${esc(item.title)}" loading="lazy">`
    : `<div class="customer-order-cover customer-order-fallback">${esc(String(item.title || 'S').slice(0, 1))}</div>`;

  const itemMarkup = item => {
    const lineTotal = Number(item.unit_price || 0) * Number(item.quantity || 1);
    const bookHref = item.work_id ? `/books/${encodeURIComponent(item.work_id)}` : '/books';
    return `
      <div class="customer-order-item">
        <a href="${bookHref}" class="customer-order-cover-link">${cover(item)}</a>
        <div class="customer-order-item-info">
          <a href="${bookHref}" class="customer-order-item-title">${esc(item.title)}</a>
          <small>${esc(item.authors || 'Trạm Sách')} · ${money(item.unit_price)} × ${Number(item.quantity || 1)}</small>
        </div>
        <strong class="customer-order-item-price">${money(lineTotal)}</strong>
      </div>
    `;
  };

  const stepperMarkup = order => {
    const status = String(order.status || 'PENDING').toUpperCase();
    if (status === 'CANCELLED') {
      return `
        <div class="order-cancelled-banner">
          <span class="order-cancelled-icon">✕</span>
          <div>
            <b>Đơn hàng đã bị hủy</b>
            <p>Số lượng sách đã được hoàn lại kho và mã ưu đãi (nếu có) đã được hoàn trả.</p>
          </div>
        </div>
      `;
    }

    const steps = [
      { key: 'PENDING', label: 'Đặt đơn' },
      { key: 'CONFIRMED', label: 'Xác nhận' },
      { key: 'PREPARING', label: 'Đóng gói' },
      { key: 'SHIPPING', label: 'Đang giao' },
      { key: 'COMPLETED', label: 'Hoàn thành' }
    ];
    const stepMap = { PENDING: 0, CONFIRMED: 1, PREPARING: 2, SHIPPING: 3, COMPLETED: 4 };
    const currentIdx = stepMap[status] ?? 0;
    const progressPct = Math.round((currentIdx / (steps.length - 1)) * 100);

    return `
      <div class="order-stepper-shell">
        <div class="order-stepper-track">
          <div class="order-stepper-bar"><span style="width:${progressPct}%"></span></div>
          ${steps.map((step, i) => {
            const isDone = i < currentIdx;
            const isCurrent = i === currentIdx;
            const cls = isDone ? 'is-done' : isCurrent ? 'is-current' : '';
            return `
              <div class="order-stepper-node ${cls}">
                <span class="order-stepper-dot">${isDone ? '✓' : i + 1}</span>
                <span class="order-stepper-text">${step.label}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  };

  const orderMarkup = order => {
    const info = statuses[order.status] || { label: order.status, cls: '' };
    const detailId = `order-detail-${Number(order.id)}`;
    const dateText = order.created_at
      ? new Date(order.created_at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '';
    const history = (order.history || []).map((entry, idx, arr) => `
      <li class="${idx === arr.length - 1 ? 'is-latest' : ''}">
        <span class="timeline-dot"></span>
        <div class="timeline-body">
          <div class="timeline-row">
            <b>${esc((statuses[entry.status]?.label) || entry.status)}</b>
            <time>${new Date(entry.created_at).toLocaleString('vi-VN')}</time>
          </div>
          ${entry.note ? `<small>${esc(entry.note)}</small>` : ''}
        </div>
      </li>
    `).join('');

    const itemCount = (order.items || []).reduce((sum, it) => sum + Number(it.quantity || 1), 0);

    return `
      <article class="customer-order-card" data-order-id="${Number(order.id)}" data-status="${esc(order.status)}">
        <header class="customer-order-top">
          <div class="order-top-left">
            <div class="order-code-row">
              <b class="customer-order-code">${esc(order.order_code)}</b>
              <button type="button" class="order-copy-btn" data-code="${esc(order.order_code)}" title="Sao chép mã đơn">Sao chép</button>
            </div>
            <span class="customer-order-date">Đặt lúc ${esc(dateText)} · ${itemCount} sản phẩm</span>
          </div>
          <div class="order-top-badges">
            <span class="customer-status ${info.cls}">${info.label}</span>
            ${paymentBadge(order.payment_status, order.refund_status)}
          </div>
          <div class="customer-order-total">
            <span class="order-overline">Tổng thanh toán</span>
            <b>${money(order.total_amount)}</b>
          </div>
        </header>

        ${stepperMarkup(order)}
        ${refundBannerMarkup(order)}

        <div class="customer-order-items">
          ${(order.items || []).map(itemMarkup).join('')}
        </div>

        <footer class="customer-order-bottom">
          <div class="delivery-info">
            <span class="delivery-pin">📍</span>
            <div>
              <b>${esc(order.recipient_name || 'Người nhận')} · ${esc(order.recipient_phone || '')}</b>
              <p>${esc(order.shipping_address || 'Chưa cập nhật địa chỉ giao hàng')}</p>
            </div>
          </div>
          <div class="order-actions">
            <button type="button" class="order-btn order-btn-ghost order-detail-toggle" aria-expanded="false" aria-controls="${detailId}">Chi tiết đơn</button>
            ${order.status === 'PENDING' ? `<button type="button" class="order-btn order-btn-danger cancel-order" data-id="${Number(order.id)}">Hủy đơn</button>` : ''}
            ${((order.status === 'COMPLETED' || (order.status === 'CANCELLED' && order.payment_status === 'PAID')) && !['REQUESTED', 'COMPLETED'].includes(String(order.refund_status || 'NONE').toUpperCase()) && order.payment_status !== 'REFUNDED') ? `<button type="button" class="order-btn order-btn-warning request-refund" data-id="${Number(order.id)}">↺ Đổi trả / Hoàn tiền</button>` : ''}
            ${order.status === 'COMPLETED' ? `<button type="button" class="order-btn order-btn-ghost print-order" data-id="${Number(order.id)}">🖨️ In hóa đơn</button>` : ''}
            ${order.status === 'COMPLETED' ? `<button type="button" class="order-btn order-btn-primary reorder" data-id="${Number(order.id)}">Mua lại</button>` : ''}
          </div>
        </footer>

        <div class="customer-order-detail" id="${detailId}" hidden>
          <section class="order-detail-col">
            <h4>Lịch sử trạng thái</h4>
            <ol class="customer-order-history">${history || '<li><div class="timeline-body">Chưa có cập nhật mới.</div></li>'}</ol>
            ${(order.shipping_carrier || order.tracking_code) ? `
              <div class="order-tracking-box">
                <b>${esc(order.shipping_carrier || 'Đơn vị vận chuyển')}</b>
                <span>Mã vận đơn: <code>${esc(order.tracking_code || 'Đang cập nhật')}</code></span>
              </div>
            ` : ''}
          </section>
          <section class="order-detail-col">
            <h4>Chi tiết thanh toán</h4>
            <div class="customer-finance">
              <div><span>Tạm tính</span><b>${money(order.subtotal)}</b></div>
              ${order.coupon_code ? `<div><span>Mã ưu đãi</span><b>${esc(order.coupon_code)}</b></div>` : ''}
              ${Number(order.discount_amount) ? `<div><span>Giảm giá</span><b class="text-discount">−${money(order.discount_amount)}</b></div>` : ''}
              <div><span>Phí vận chuyển</span><b>${Number(order.shipping_fee) ? money(order.shipping_fee) : 'Miễn phí'}</b></div>
              <div class="finance-total"><span>Tổng cộng</span><b>${money(order.total_amount)}</b></div>
            </div>
            <div class="order-detail-meta">
              <span><b>Phương thức:</b> ${esc(order.payment_method || 'COD')}</span>
              <span><b>Thanh toán:</b> ${order.payment_status === 'PAID' ? 'Đã thanh toán' : order.payment_status === 'REFUNDED' ? 'Đã hoàn tiền' : 'Chưa thanh toán'}</span>
            </div>
          </section>
        </div>
      </article>
    `;
  };

  function bankFieldsMarkup() {
    return `
      <div class="refund-bank-box">
        <div class="refund-bank-title">💳 Tài khoản ngân hàng nhận hoàn tiền</div>
        <div class="refund-bank-grid">
          <label>Ngân hàng *
            <select id="refund-bank-bin" required>
              <option value="">-- Chọn ngân hàng --</option>
              ${BANKS.map(b => `<option value="${b.bin}" data-name="${esc(b.name)}">${esc(b.name)} (${b.bin})</option>`).join('')}
            </select>
          </label>
          <label>Số tài khoản *
            <input id="refund-account-no" type="text" inputmode="numeric" placeholder="VD: 0123456789" required>
          </label>
          <label class="wide">Tên chủ tài khoản (viết hoa không dấu) *
            <input id="refund-account-name" type="text" placeholder="VD: NGUYEN VAN A" required>
          </label>
        </div>
      </div>
    `;
  }

  function readBankFields(dialog) {
    const sel = dialog.querySelector('#refund-bank-bin');
    const bin = sel?.value?.trim() || '';
    const bankName = sel?.selectedOptions?.[0]?.dataset?.name || bin;
    const accNo = (dialog.querySelector('#refund-account-no')?.value || '').trim();
    const accName = (dialog.querySelector('#refund-account-name')?.value || '').trim().toUpperCase();
    if (!bin || !accNo || !accName) return null;
    return { refundBankBin: bin, refundBankName: bankName, refundAccountNo: accNo, refundAccountName: accName };
  }

  function showCancelDialog(order, onConfirm) {
    document.querySelector('#cancel-order-dialog')?.remove();
    const isPaid = String(order.payment_status || 'UNPAID').toUpperCase() === 'PAID';
    const dialog = document.createElement('div');
    dialog.id = 'cancel-order-dialog';
    dialog.className = 'cancel-order-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = `
      <div class="cancel-modal-backdrop"></div>
      <div class="cancel-modal-panel">
        <header>
          <h3>Hủy đơn hàng ${esc(order.order_code)}</h3>
          <button type="button" class="cancel-modal-close" aria-label="Đóng">✕</button>
        </header>
        <div class="cancel-modal-body">
          <p>${isPaid ? `Đơn hàng này đã thanh toán <b>${money(order.total_amount)}</b>. Sau khi hủy, Trạm Sách sẽ chuyển khoản hoàn tiền về tài khoản bạn cung cấp.` : 'Vui lòng chọn lý do hủy đơn (sách sẽ tự động hoàn lại kho):'}</p>
          <div class="cancel-reasons">
            <label><input type="radio" name="cancel-reason" value="Muốn đổi địa chỉ giao hàng"><span>Muốn đổi địa chỉ giao hàng</span></label>
            <label><input type="radio" name="cancel-reason" value="Đặt nhầm số lượng hoặc sản phẩm"><span>Đặt nhầm số lượng hoặc sản phẩm</span></label>
            <label><input type="radio" name="cancel-reason" value="Muốn đổi phương thức thanh toán"><span>Muốn đổi phương thức thanh toán</span></label>
            <label><input type="radio" name="cancel-reason" value="Đổi ý, không muốn mua nữa"><span>Đổi ý, không muốn mua nữa</span></label>
            <label><input type="radio" name="cancel-reason" value="other"><span>Lý do khác</span></label>
          </div>
          <textarea id="cancel-reason-other" placeholder="Nhập lý do cụ thể…" rows="2" hidden></textarea>
          ${isPaid ? bankFieldsMarkup() : ''}
          <div id="cancel-modal-error" class="refund-modal-error"></div>
        </div>
        <footer>
          <button type="button" class="order-btn order-btn-ghost" id="cancel-modal-dismiss">Giữ lại đơn</button>
          <button type="button" class="order-btn order-btn-danger-solid" id="cancel-modal-confirm">${isPaid ? 'Hủy đơn & Yêu cầu hoàn tiền' : 'Xác nhận hủy đơn'}</button>
        </footer>
      </div>`;
    document.body.appendChild(dialog);
    requestAnimationFrame(() => dialog.classList.add('is-open'));

    const close = () => {
      dialog.classList.remove('is-open');
      setTimeout(() => dialog.remove(), 220);
    };
    dialog.querySelector('.cancel-modal-close').onclick = close;
    dialog.querySelector('#cancel-modal-dismiss').onclick = close;
    dialog.querySelector('.cancel-modal-backdrop').onclick = close;

    dialog.querySelectorAll('[name="cancel-reason"]').forEach(radio => {
      radio.onchange = () => {
        dialog.querySelector('#cancel-reason-other').hidden = radio.value !== 'other';
      };
    });

    dialog.querySelector('#cancel-modal-confirm').onclick = async () => {
      const errBox = dialog.querySelector('#cancel-modal-error');
      errBox.textContent = '';
      const selected = dialog.querySelector('[name="cancel-reason"]:checked');
      if (!selected) {
        errBox.textContent = 'Vui lòng chọn lý do hủy đơn.';
        return;
      }
      const reason = selected.value === 'other'
        ? (dialog.querySelector('#cancel-reason-other').value.trim() || 'Khách hàng yêu cầu hủy')
        : selected.value;
      let bankInfo = {};
      if (isPaid) {
        const parsed = readBankFields(dialog);
        if (!parsed) {
          errBox.textContent = 'Vui lòng nhập đầy đủ Ngân hàng, Số tài khoản và Tên chủ tài khoản nhận hoàn tiền.';
          return;
        }
        bankInfo = parsed;
      }
      close();
      await onConfirm({ reason, ...bankInfo });
    };
  }

  function showRefundDialog(order, onConfirm) {
    document.querySelector('#cancel-order-dialog')?.remove();
    const dialog = document.createElement('div');
    dialog.id = 'cancel-order-dialog';
    dialog.className = 'cancel-order-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = `
      <div class="cancel-modal-backdrop"></div>
      <div class="cancel-modal-panel">
        <header>
          <h3>Đổi trả / Hoàn tiền · ${esc(order.order_code)}</h3>
          <button type="button" class="cancel-modal-close" aria-label="Đóng">✕</button>
        </header>
        <div class="cancel-modal-body">
          <p>Số tiền hoàn dự kiến: <b style="color:#C65A3A">${money(order.total_amount)}</b>. Vui lòng chọn lý do và nhập tài khoản nhận chuyển khoản:</p>
          <div class="cancel-reasons">
            <label><input type="radio" name="refund-reason" value="Sách bị lỗi in ấn / thiếu trang"><span>Sách bị lỗi in ấn / thiếu trang</span></label>
            <label><input type="radio" name="refund-reason" value="Sách bị móp méo, hư hỏng khi vận chuyển"><span>Sách bị móp méo, hư hỏng khi vận chuyển</span></label>
            <label><input type="radio" name="refund-reason" value="Giao sai tựa sách hoặc thiếu số lượng"><span>Giao sai tựa sách hoặc thiếu số lượng</span></label>
            <label><input type="radio" name="refund-reason" value="Đã chuyển khoản nhưng muốn hủy/trả đơn"><span>Đã chuyển khoản nhưng muốn hủy/trả đơn</span></label>
            <label><input type="radio" name="refund-reason" value="other"><span>Lý do khác</span></label>
          </div>
          <textarea id="refund-reason-other" placeholder="Mô tả chi tiết tình trạng sách…" rows="2" hidden></textarea>
          ${bankFieldsMarkup()}
          <div id="refund-modal-error" class="refund-modal-error"></div>
        </div>
        <footer>
          <button type="button" class="order-btn order-btn-ghost" id="refund-modal-dismiss">Đóng</button>
          <button type="button" class="order-btn order-btn-primary" id="refund-modal-confirm">Gửi yêu cầu hoàn tiền</button>
        </footer>
      </div>`;
    document.body.appendChild(dialog);
    requestAnimationFrame(() => dialog.classList.add('is-open'));

    const close = () => {
      dialog.classList.remove('is-open');
      setTimeout(() => dialog.remove(), 220);
    };
    dialog.querySelector('.cancel-modal-close').onclick = close;
    dialog.querySelector('#refund-modal-dismiss').onclick = close;
    dialog.querySelector('.cancel-modal-backdrop').onclick = close;

    dialog.querySelectorAll('[name="refund-reason"]').forEach(radio => {
      radio.onchange = () => {
        dialog.querySelector('#refund-reason-other').hidden = radio.value !== 'other';
      };
    });

    dialog.querySelector('#refund-modal-confirm').onclick = async () => {
      const errBox = dialog.querySelector('#refund-modal-error');
      errBox.textContent = '';
      const selected = dialog.querySelector('[name="refund-reason"]:checked');
      if (!selected) {
        errBox.textContent = 'Vui lòng chọn lý do đổi trả / hoàn tiền.';
        return;
      }
      const reason = selected.value === 'other'
        ? dialog.querySelector('#refund-reason-other').value.trim()
        : selected.value;
      if (reason.length < 3) {
        errBox.textContent = 'Vui lòng mô tả cụ thể lý do đổi trả.';
        return;
      }
      const bankInfo = readBankFields(dialog);
      if (!bankInfo) {
        errBox.textContent = 'Vui lòng nhập đầy đủ Ngân hàng, Số tài khoản và Tên chủ tài khoản nhận hoàn tiền.';
        return;
      }
      close();
      await onConfirm({ reason, ...bankInfo });
    };
  }

  function printOrder(order) {
    const printWin = window.open('', '_blank', 'width=720,height=820');
    if (!printWin) return;
    printWin.document.write(`<!DOCTYPE html><html lang="vi"><head>
      <meta charset="utf-8"><title>Hóa đơn ${esc(order.order_code)}</title>
      <style>
        *{box-sizing:border-box;margin:0;padding:0}
        body{font-family:Arial,sans-serif;font-size:13px;color:#1f2937;padding:28px;max-width:640px;margin:0 auto}
        .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;border-bottom:2px solid #1F3D2E;padding-bottom:14px}
        .brand{font-size:22px;font-weight:800;color:#1F3D2E}.brand small{display:block;font-size:11px;font-weight:400;color:#6b7280}
        .meta{text-align:right}.meta b{font-size:15px}.meta p{font-size:12px;color:#6b7280;margin-top:2px}
        table{width:100%;border-collapse:collapse;margin:18px 0}
        th{background:#1F3D2E;color:#fff;padding:9px 12px;font-size:12px;text-align:left}
        td{padding:9px 12px;border-bottom:1px solid #e5e7eb;font-size:13px}
        .total-row td{font-weight:700;border-top:2px solid #1F3D2E}
        .footer{margin-top:24px;padding-top:14px;border-top:1px solid #e5e7eb;font-size:11px;color:#6b7280;text-align:center}
      </style>
    </head><body>
      <div class="header">
        <div class="brand">TRẠM SÁCH<small>tramsach.vn · admintramsach@gmail.com</small></div>
        <div class="meta"><b>HÓA ĐƠN ĐƠN HÀNG</b><p>Mã: ${esc(order.order_code)}</p><p>Ngày: ${new Date(order.created_at).toLocaleDateString('vi-VN')}</p></div>
      </div>
      <p><b>Người nhận:</b> ${esc(order.recipient_name || '')} · ${esc(order.recipient_phone || '')}</p>
      <p style="margin-top:4px"><b>Địa chỉ:</b> ${esc(order.shipping_address || '')}</p>
      <table>
        <tr><th>Tên sách</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr>
        ${(order.items || []).map(it => `<tr><td>${esc(it.title)}</td><td>${it.quantity}</td><td>${money(it.unit_price)}</td><td>${money(Number(it.unit_price) * Number(it.quantity))}</td></tr>`).join('')}
        <tr class="total-row"><td colspan="3">Tổng thanh toán</td><td>${money(order.total_amount)}</td></tr>
      </table>
      <div class="footer">Cảm ơn bạn đã tin tưởng và đồng hành cùng Trạm Sách!</div>
    </body></html>`);
    printWin.document.close();
    setTimeout(() => printWin.print(), 350);
  }

  async function reorderItems(order) {
    for (const item of (order.items || [])) {
      await request('/api/items/cart', {
        method: 'POST',
        body: JSON.stringify({
          workId: item.work_id,
          quantity: item.quantity || 1,
          selected: true,
          title: item.title,
          authors: item.authors,
          cover: item.cover_url
        })
      });
    }
    location.assign('/cart');
  }

  let allOrders = [];
  let activeFilter = 'ALL';
  let searchQuery = '';

  function filterOrders() {
    const q = searchQuery.trim().toLowerCase();
    return allOrders.filter(order => {
      const refStatus = String(order.refund_status || 'NONE').toUpperCase();
      const payStatus = String(order.payment_status || 'UNPAID').toUpperCase();
      if (activeFilter === 'PENDING' && order.status !== 'PENDING') return false;
      if (activeFilter === 'IN_PROGRESS' && !['CONFIRMED', 'PREPARING', 'SHIPPING'].includes(order.status)) return false;
      if (activeFilter === 'COMPLETED' && order.status !== 'COMPLETED') return false;
      if (activeFilter === 'REFUND_PENDING' && refStatus !== 'REQUESTED') return false;
      if (activeFilter === 'REFUNDED' && !(payStatus === 'REFUNDED' || refStatus === 'COMPLETED')) return false;
      if (activeFilter === 'CANCELLED' && order.status !== 'CANCELLED') return false;
      if (q) {
        const matchCode = String(order.order_code || '').toLowerCase().includes(q);
        const matchBook = (order.items || []).some(it => String(it.title || '').toLowerCase().includes(q));
        if (!matchCode && !matchBook) return false;
      }
      return true;
    });
  }

  function renderOrderList() {
    const listEl = document.querySelector('#orders-list-container');
    if (!listEl) return;
    const filtered = filterOrders();
    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="orders-empty-filter">
          <div class="empty-icon">📦</div>
          <h3>Không tìm thấy đơn hàng nào</h3>
          <p>${searchQuery ? `Không có đơn nào khớp với "${esc(searchQuery)}".` : 'Hiện chưa có đơn hàng ở trạng thái này.'}</p>
        </div>
      `;
      return;
    }
    listEl.innerHTML = filtered.map(orderMarkup).join('');
    bindCardEvents(listEl);
  }

  function bindCardEvents(scope) {
    scope.querySelectorAll('.order-copy-btn').forEach(btn => {
      btn.onclick = () => {
        const code = btn.dataset.code || '';
        navigator.clipboard?.writeText(code).catch(() => {});
        btn.textContent = 'Đã chép ✓';
        setTimeout(() => { btn.textContent = 'Sao chép'; }, 1500);
      };
    });

    scope.querySelectorAll('.order-detail-toggle').forEach(button => {
      button.onclick = () => {
        const detail = document.getElementById(button.getAttribute('aria-controls'));
        if (!detail) return;
        const open = detail.hidden;
        detail.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        button.textContent = open ? 'Ẩn chi tiết' : 'Chi tiết đơn';
      };
    });

    scope.querySelectorAll('.cancel-order').forEach(button => {
      button.onclick = () => {
        const order = allOrders.find(o => Number(o.id) === Number(button.dataset.id));
        if (!order) return;
        showCancelDialog(order, async payload => {
          button.disabled = true;
          button.textContent = 'Đang hủy…';
          try {
            await request(`/api/orders/${order.id}/cancel`, {
              method: 'PATCH',
              body: JSON.stringify(payload)
            });
            await boot();
          } catch (error) {
            button.disabled = false;
            button.textContent = 'Hủy đơn';
            if (window.toast) window.toast({ title: 'Không thể hủy đơn', message: error.message, kind: 'error' });
            else alert(error.message);
          }
        });
      };
    });

    scope.querySelectorAll('.request-refund').forEach(button => {
      button.onclick = () => {
        const order = allOrders.find(o => Number(o.id) === Number(button.dataset.id));
        if (!order) return;
        showRefundDialog(order, async payload => {
          button.disabled = true;
          button.textContent = 'Đang gửi…';
          try {
            await request(`/api/orders/${order.id}/refund-request`, {
              method: 'POST',
              body: JSON.stringify(payload)
            });
            await boot();
          } catch (error) {
            button.disabled = false;
            button.textContent = '↺ Đổi trả / Hoàn tiền';
            if (window.toast) window.toast({ title: 'Không thể gửi yêu cầu', message: error.message, kind: 'error' });
            else alert(error.message);
          }
        });
      };
    });

    scope.querySelectorAll('.reorder').forEach(button => {
      button.onclick = () => {
        const order = allOrders.find(o => Number(o.id) === Number(button.dataset.id));
        if (!order) return;
        button.disabled = true;
        button.textContent = 'Đang thêm…';
        reorderItems(order).catch(error => {
          button.disabled = false;
          button.textContent = 'Mua lại';
          if (window.toast) window.toast({ title: 'Không thể đặt lại đơn', message: error.message, kind: 'error' });
          else alert(error.message);
        });
      };
    });

    scope.querySelectorAll('.print-order').forEach(button => {
      button.onclick = () => {
        const order = allOrders.find(o => Number(o.id) === Number(button.dataset.id));
        if (order) printOrder(order);
      };
    });
  }

  async function boot() {
    try {
      const user = await request('/api/session');
      if (!user?.id) {
        location.assign('/login?next=/orders');
        return;
      }

      const nav = document.querySelector('#account-nav');
      if (nav && !nav.querySelector('.nav-fav')) {
        nav.innerHTML = `
          <a href="/account">${esc(user.name)}</a>
          <a class="nav-fav" href="/favorites">♡ Yêu thích</a>
          <a href="/orders">Đơn hàng</a>
          <a class="cart" href="/cart">Giỏ hàng</a>
          <button class="pill light" id="logout">Thoát</button>
        `;
        document.querySelector('#logout')?.addEventListener('click', async () => {
          await request('/api/auth/logout', { method: 'POST' });
          location.assign('/');
        });
        if (typeof window.updateFavoriteCount === 'function') window.updateFavoriteCount();
        if (typeof window.updateCartCount === 'function') window.updateCartCount();
      }

      const [ordersData, banksData] = await Promise.all([
        request('/api/orders'),
        request('/api/banks').catch(() => [])
      ]);
      if (Array.isArray(banksData) && banksData.length) {
        BANKS = banksData.map(b => ({ bin: b.bank_code, name: b.bank_name }));
      }
      allOrders = ordersData;
      const totalSpent = allOrders
        .filter(o => o.status !== 'CANCELLED')
        .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
      const countPending = allOrders.filter(o => o.status === 'PENDING').length;
      const countProgress = allOrders.filter(o => ['CONFIRMED', 'PREPARING', 'SHIPPING'].includes(o.status)).length;
      const countDone = allOrders.filter(o => o.status === 'COMPLETED').length;
      const countRefundPending = allOrders.filter(o => String(o.refund_status || 'NONE').toUpperCase() === 'REQUESTED').length;
      const countRefunded = allOrders.filter(o => String(o.payment_status || '').toUpperCase() === 'REFUNDED' || String(o.refund_status || 'NONE').toUpperCase() === 'COMPLETED').length;
      const countCancel = allOrders.filter(o => o.status === 'CANCELLED').length;

      root.innerHTML = `
        <section class="orders-page">
          <div class="orders-hero">
            <div>
              <span class="eyebrow">TÀI KHOẢN CỦA TÔI</span>
              <h1 class="orders-title">Đơn hàng của bạn</h1>
              <p class="orders-intro">Theo dõi tiến trình vận chuyển, quản lý đơn đang chờ hoặc đặt lại các cuốn sách yêu thích.</p>
            </div>
            <a class="order-btn order-btn-primary" href="/books">+ Tiếp tục mua sách</a>
          </div>

          ${allOrders.length ? `
            <div class="orders-kpi-grid">
              <div class="orders-kpi-card">
                <span class="kpi-label">Tổng đơn hàng</span>
                <b class="kpi-value">${allOrders.length}</b>
              </div>
              <div class="orders-kpi-card">
                <span class="kpi-label">Đang xử lý & giao</span>
                <b class="kpi-value is-amber">${countPending + countProgress}</b>
              </div>
              <div class="orders-kpi-card">
                <span class="kpi-label">Giao thành công</span>
                <b class="kpi-value is-green">${countDone}</b>
              </div>
              <div class="orders-kpi-card">
                <span class="kpi-label">Tổng chi tiêu</span>
                <b class="kpi-value is-rust">${money(totalSpent)}</b>
              </div>
            </div>

            <div class="orders-toolbar">
              <div class="orders-filter-tabs" role="tablist">
                <button type="button" class="orders-tab ${activeFilter === 'ALL' ? 'is-active' : ''}" data-filter="ALL">Tất cả <span>${allOrders.length}</span></button>
                <button type="button" class="orders-tab ${activeFilter === 'PENDING' ? 'is-active' : ''}" data-filter="PENDING">Chờ xác nhận <span>${countPending}</span></button>
                <button type="button" class="orders-tab ${activeFilter === 'IN_PROGRESS' ? 'is-active' : ''}" data-filter="IN_PROGRESS">Đang giao <span>${countProgress}</span></button>
                <button type="button" class="orders-tab ${activeFilter === 'COMPLETED' ? 'is-active' : ''}" data-filter="COMPLETED">Hoàn thành <span>${countDone}</span></button>
                <button type="button" class="orders-tab ${activeFilter === 'REFUND_PENDING' ? 'is-active' : ''}" data-filter="REFUND_PENDING">Chờ hoàn tiền <span>${countRefundPending}</span></button>
                <button type="button" class="orders-tab ${activeFilter === 'REFUNDED' ? 'is-active' : ''}" data-filter="REFUNDED">Đã hoàn tiền <span>${countRefunded}</span></button>
                <button type="button" class="orders-tab ${activeFilter === 'CANCELLED' ? 'is-active' : ''}" data-filter="CANCELLED">Đã hủy <span>${countCancel}</span></button>
              </div>
              <div class="orders-search-box">
                <input type="search" id="orders-search-input" value="${esc(searchQuery)}" placeholder="Tìm mã đơn hoặc tên sách…">
              </div>
            </div>

            <div id="orders-list-container"></div>
          ` : `
            <div class="orders-empty">
              <div class="empty-icon">📚</div>
              <h2>Bạn chưa có đơn hàng nào</h2>
              <p>Những cuốn sách bạn đặt mua tại Trạm Sách sẽ hiển thị đầy đủ tại đây.</p>
              <a class="order-btn order-btn-primary" href="/books">Khám phá kho sách ngay</a>
            </div>
          `}
        </section>
      `;

      if (allOrders.length) {
        document.querySelectorAll('.orders-tab').forEach(tab => {
          tab.onclick = () => {
            activeFilter = tab.dataset.filter;
            document.querySelectorAll('.orders-tab').forEach(t => t.classList.toggle('is-active', t === tab));
            renderOrderList();
          };
        });

        const searchInput = document.querySelector('#orders-search-input');
        if (searchInput) {
          searchInput.oninput = () => {
            searchQuery = searchInput.value;
            renderOrderList();
          };
        }

        renderOrderList();
      }
    } catch (error) {
      root.innerHTML = `
        <section class="orders-page">
          <div class="orders-empty">
            <h2>Không thể tải danh sách đơn hàng</h2>
            <p>${esc(error.message)}</p>
            <a class="order-btn order-btn-primary" href="/orders">Thử lại</a>
          </div>
        </section>
      `;
    }
  }

  boot();
})();
