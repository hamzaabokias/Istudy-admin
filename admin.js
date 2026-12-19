// دالة فورية التنفيذ (IIFE) لعزل المتغيرات ومنع تسربها إلى النطاق العام window
(function () {
  // رابط مشروع Supabase الأساسي
  var SUPABASE_URL = "https://djopeyqhviwbbjptpnae.supabase.co";
  // المفتاح العام (Publishable / Anon Key) للمصادقة وطلبات REST وStorage
  var SUPABASE_ANON_KEY = "sb_publishable_lABsuD9liuAMAPFmzvUa6w_bI1sy1Oo";
  // اسم الـ Bucket المخصص لتخزين صور القائمة والفعاليات والمعرض
  var BUCKET = "menu-images";
  // مفتاح حفظ بيانات جلسة تسجيل الدخول في localStorage
  var SESSION_KEY = "istudy_admin_session";
  // مفتاح حفظ بيانات تسجيل الدخول (البريد وكلمة المرور) في localStorage
  var CREDS_KEY = "istudy_saved_credentials";

  // دالة مختصرة لجلب عنصر HTML عبر id
  var $ = function (id) {
    return document.getElementById(id);
  };

  // تخزين معرف الصف الحالي في جدول config (إذا كان موجوداً)
  var configRowId = null;
  // تخزين كائن الإعدادات (JSONB) الحالي للمحافظة على أي مفاتيح إضافية عند التحديث
  var currentConfigData = {};

  // تخزين قائمة المنتجات المحملة لتسهيل البحث الفوري
  var allProducts = [];

  // حالة تعديل المنتج الحالي (null عند الإضافة، أو معرف المنتج عند التعديل)
  var editingProductId = null;
  var editingProductRecord = null;
  // حالة تعديل الصنف (null = إضافة)
  var editingCatId = null;
  var editingCatRecord = null;
  // عملة سعر المنتج بالنموذج: "SYP" (افتراضي) أو "USD"
  var priceCur = "SYP";

  // قراءة جلسة المستخدم المخزنة محلياً وإرجاع كائن أو null
  function getSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    } catch (e) {
      return null;
    }
  }

  // حفظ جلسة تسجيل الدخول في localStorage أو حذفها عند تمرير null
  function setSession(s) {
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  // قراءة بيانات تسجيل الدخول المحفوظة في localStorage
  function getSavedCreds() {
    try {
      var raw = localStorage.getItem(CREDS_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.email && parsed.password) return parsed;
      return null;
    } catch (e) {
      return null;
    }
  }

  // حفظ أو حذف بيانات تسجيل الدخول في localStorage
  function saveCreds(email, password) {
    try {
      localStorage.setItem(CREDS_KEY, JSON.stringify({ email: email, password: password }));
    } catch (e) {}
  }

  function clearSavedCreds() {
    try {
      localStorage.removeItem(CREDS_KEY);
    } catch (e) {}
  }

  // تحديث واجهة البيانات المحفوظة في شاشة الدخول
  function syncSavedCredsUI() {
    var creds = getSavedCreds();
    var box = $("saved-creds-box");
    if (!box) return;
    if (creds) {
      box.classList.remove("hidden");
      $("saved-email-label").textContent = creds.email;
    } else {
      box.classList.add("hidden");
      $("saved-email-label").textContent = "";
    }
  }

  // تهريب النصوص قبل إدخالها بـ innerHTML
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&", "<": "<", ">": ">", '"': "", "'": "'" }[c];
    });
  }

  // تجديد الجلسة تلقائياً بالـ refresh_token (الـ access_token بيخلص بعد ساعة)
  function refreshSession(rt, done) {
    var x = new XMLHttpRequest();
    x.open("POST", SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token", true);
    x.setRequestHeader("apikey", SUPABASE_ANON_KEY);
    x.setRequestHeader("Content-Type", "application/json");
    x.onload = function () {
      try {
        var d = JSON.parse(x.responseText);
        if (x.status === 200 && d.access_token) {
          setSession(d);
          return done(true);
        }
      } catch (e) {}
      done(false);
    };
    x.onerror = function () {
      done(false);
    };
    x.send(JSON.stringify({ refresh_token: rt }));
  }

  // عرض رسالة حالة أو خطأ أسفل النماذج وتلوينها حسب النوع
  function setMsg(id, text, isErr) {
    var n = $(id);
    if (!n) return;
    n.textContent = text || "";
    n.className = "msg " + (text ? (isErr ? "err" : "ok") : "");
  }

  // دالة عامة لإرسال طلبات HTTP غير متزامنة إلى Supabase (Auth, REST, Storage)
  function api(method, path, body, isFile, cb, retried) {
    var s0 = getSession();
    if (!retried && s0 && s0.refresh_token && s0.expires_at && path.indexOf("/auth/v1/") !== 0 && s0.expires_at - 30 < Date.now() / 1000) {
      return refreshSession(s0.refresh_token, function (ok) {
        if (!ok) {
          setSession(null);
          showAuth();
          return cb("انتهت الجلسة، سجّل الدخول من جديد", null);
        }
        api(method, path, body, isFile, cb, true);
      });
    }

    var session = getSession();
    var token = (session && session.access_token) || SUPABASE_ANON_KEY;
    var xhr = new XMLHttpRequest();
    xhr.open(method, SUPABASE_URL + path, true);
    xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
    xhr.setRequestHeader("Authorization", "Bearer " + token);

    if (isFile) {
      xhr.setRequestHeader("Content-Type", body.type || "application/octet-stream");
    } else if (body !== undefined && body !== null) {
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.setRequestHeader("Prefer", "return=representation");
    }

    xhr.onload = function () {
      var data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch (e) {
        data = xhr.responseText;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        cb(null, data);
      } else {
        if (xhr.status === 401 && path.indexOf("/auth/v1/") !== 0) {
          setSession(null);
          showAuth();
        }
        var errText = (data && (data.msg || data.message || data.error_description)) || "HTTP " + xhr.status;
        cb(errText, data);
      }
    };

    xhr.onerror = function () {
      cb("خطأ في الاتصال بالشبكة", null);
    };

    if (body === undefined || body === null) xhr.send();
    else if (isFile) xhr.send(body);
    else xhr.send(JSON.stringify(body));
  }

  // رفع ملف صورة إلى مجلد داخل Bucket وإرجاع الرابط العام (Public URL)
  function uploadFile(folder, file, cb) {
    if (!file) return cb(null, "");
    var cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    var objectPath = folder + "/" + Date.now() + "_" + cleanName;
    api("POST", "/storage/v1/object/" + BUCKET + "/" + objectPath, file, true, function (err) {
      if (err) return cb(err, "");
      var publicUrl = SUPABASE_URL + "/storage/v1/object/public/" + BUCKET + "/" + objectPath;
      cb(null, publicUrl);
    });
  }

  // إظهار صندوق تسجيل الدخول وإخفاء لوحة الإدارة
  function showAuth() {
    $("login-box").classList.remove("hidden");
    $("panel-box").classList.add("hidden");
    syncSavedCredsUI();
  }

  // إظهار لوحة الإدارة وتعبئة بيانات المستخدم وتحميل جميع الأقسام
  function showPanel() {
    var s = getSession();
    $("login-box").classList.add("hidden");
    $("panel-box").classList.remove("hidden");
    $("user-email").textContent = (s && s.user && s.user.email) || "";
    loadCategories();
    loadProducts();
    loadEvents();
    loadConfig();
  }

  // تنفيذ طلب تسجيل الدخول بالبريد وكلمة المرور
  function performLogin(emailVal, passwordVal, shouldSave) {
    setMsg("login-msg", "جاري تسجيل الدخول...", false);
    api(
      "POST",
      "/auth/v1/token?grant_type=password",
      {
        email: emailVal,
        password: passwordVal,
      },
      false,
      function (err, data) {
        if (err || !data || !data.access_token) {
          setMsg("login-msg", err || "فشل تسجيل الدخول", true);
          return;
        }
        if (shouldSave) {
          saveCreds(emailVal, passwordVal);
        }
        setSession(data);
        setMsg("login-msg", "", false);
        showPanel();
      },
    );
  }

  /* التبويبات */
  document.querySelectorAll(".tab-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var target = btn.getAttribute("data-tab");
      document.querySelectorAll(".tab-btn").forEach(function (b) {
        b.classList.toggle("active", b === btn);
      });
      ["menu", "events", "general"].forEach(function (name) {
        $("tab-" + name).classList.toggle("hidden", name !== target);
      });
    });
  });

  /* تسجيل الدخول والخروج و localStorage */
  $("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var emailVal = $("email").value.trim();
    var passwordVal = $("password").value;
    var shouldSave = $("remember-creds").checked;
    performLogin(emailVal, passwordVal, shouldSave);
  });

  $("fill-creds-btn").addEventListener("click", function () {
    var creds = getSavedCreds();
    if (!creds) return;
    $("email").value = creds.email;
    $("password").value = creds.password;
    $("remember-creds").checked = true;
    setMsg("login-msg", "تمت تعبئة البيانات المحفوظة", false);
  });

  $("quick-login-btn").addEventListener("click", function () {
    var creds = getSavedCreds();
    if (!creds) return;
    $("email").value = creds.email;
    $("password").value = creds.password;
    performLogin(creds.email, creds.password, true);
  });

  $("clear-creds-btn").addEventListener("click", function () {
    clearSavedCreds();
    syncSavedCredsUI();
    setMsg("login-msg", "تم حذف البيانات المحفوظة من localStorage", false);
  });

  $("logout-btn").addEventListener("click", function () {
    setSession(null);
    showAuth();
  });

  /* ---------- Categories ---------- */
  function resetCatForm() {
    editingCatId = null;
    editingCatRecord = null;
    $("cat-form").reset();
    $("cat-id").disabled = false;
    $("cat-form-title").textContent = "إضافة صنف جديد (Categories)";
    $("cat-submit-btn").textContent = "حفظ الصنف";
    $("cat-cancel-btn").classList.add("hidden");
    $("cat-img-box").classList.add("hidden");
    $("cat-img-hint").textContent = "";
  }

  function startEditCat(c) {
    editingCatId = c.id;
    editingCatRecord = c;
    $("cat-form").reset();
    $("cat-id").value = c.id;
    $("cat-id").disabled = true; // المعرّف مرتبط بالمنتجات، ما بينغيّر
    $("cat-name-ar").value = c.name_ar || "";
    $("cat-name").value = c.name || "";
    var has = !!c.image;
    $("cat-img-box").classList.toggle("hidden", !has);
    if (has) $("cat-img-preview").src = c.image;
    $("cat-img-hint").textContent = has ? "اختار صورة جديدة إذا بدك تبدّل الحالية" : "";
    $("cat-form-title").textContent = "تعديل الصنف: " + c.id;
    $("cat-submit-btn").textContent = "حفظ التعديلات";
    $("cat-cancel-btn").classList.remove("hidden");
    setMsg("cat-msg", "", false);
    $("cat-form").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  $("cat-cancel-btn").addEventListener("click", function () {
    resetCatForm();
    setMsg("cat-msg", "", false);
  });

  function loadCategories() {
    api("GET", "/rest/v1/categories?select=*&order=id.asc", null, false, function (err, rows) {
      if (err) return;
      var list = Array.isArray(rows) ? rows : [];
      var sel = $("prod-cat");
      sel.innerHTML = list
        .map(function (c) {
          return '<option value="' + esc(c.id) + '">' + esc(c.name_ar || c.name) + " (" + esc(c.id) + ")</option>";
        })
        .join("");

      var box = $("cat-list");
      box.innerHTML = "";
      if (!list.length) {
        box.innerHTML = '<div class="item-meta" style="padding:10px;">لا توجد أصناف مضافة بعد.</div>';
        return;
      }

      list.forEach(function (c) {
        var row = document.createElement("div");
        row.className = "row-item";
        row.innerHTML =
          '<div class="row-left">' +
          (c.image ? '<img class="thumb" src="' + esc(c.image) + '" alt="">' : '<div class="thumb"></div>') +
          '<div><strong>' +
          esc(c.name_ar || c.name) +
          '</strong> <span class="badge-pill">' +
          esc(c.id) +
          "</span>" +
          (c.name ? '<div class="item-meta">' + esc(c.name) + "</div>" : "") +
          "</div></div>";

        var del = document.createElement("button");
        del.type = "button";
        del.className = "danger";
        del.textContent = "حذف";
        del.addEventListener("click", function () {
          if (!confirm("حذف الصنف بيحذف كل منتجاته. متأكد؟")) return;
          api("DELETE", "/rest/v1/categories?id=eq." + encodeURIComponent(c.id), null, false, function (e2) {
            if (!e2) {
              loadCategories();
              loadProducts();
            }
          });
        });
        var edit = document.createElement("button");
        edit.type = "button";
        edit.className = "secondary";
        edit.textContent = "تعديل";
        edit.addEventListener("click", function () {
          startEditCat(c);
        });
        var acts = document.createElement("div");
        acts.className = "row-actions";
        acts.appendChild(edit);
        acts.appendChild(del);
        row.appendChild(acts);
        box.appendChild(row);
      });
    });
  }

  $("cat-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var isEditCat = editingCatId !== null;
    if (!isEditCat && !/^[a-z0-9_-]+$/.test($("cat-id").value.trim())) {
      return setMsg("cat-msg", "المعرّف: أحرف إنجليزية صغيرة وأرقام و - و _ فقط", true);
    }
    setMsg("cat-msg", "جاري الحفظ...", false);
    var file = $("cat-file").files[0];
    uploadFile("categories", file, function (upErr, imgUrl) {
      if (upErr) return setMsg("cat-msg", upErr, true);
      if (isEditCat) {
        var prev = (editingCatRecord && editingCatRecord.image) || null;
        var img = imgUrl || ($("cat-img-remove").checked ? null : prev);
        return api(
          "PATCH",
          "/rest/v1/categories?id=eq." + encodeURIComponent(editingCatId),
          { name_ar: $("cat-name-ar").value.trim(), name: $("cat-name").value.trim(), image: img },
          false,
          function (err) {
            if (err) return setMsg("cat-msg", err, true);
            resetCatForm();
            setMsg("cat-msg", "تم تحديث الصنف بنجاح", false);
            loadCategories();
          },
        );
      }
      api(
        "POST",
        "/rest/v1/categories",
        {
          id: $("cat-id").value.trim(),
          name_ar: $("cat-name-ar").value.trim(),
          name: $("cat-name").value.trim(),
          image: imgUrl || null,
        },
        false,
        function (err) {
          if (err) return setMsg("cat-msg", err, true);
          $("cat-form").reset();
          setMsg("cat-msg", "تم حفظ الصنف بنجاح", false);
          loadCategories();
        },
      );
    });
  });

  /* ---------- Products ---------- */
  // معاينة تحت خانة السعر: كم رح يشوف الزبون بالليرة
  function updateHint() {
    var h = $("prod-price-hint");
    if (!h) return;
    h.className = "hint";
    if (priceCur !== "USD") {
      h.textContent = "";
      return;
    }
    var rate = Number(currentConfigData.usdRate) || 0;
    if (!rate) {
      h.className = "hint warn";
      h.textContent = "⚠ حدد سعر الدولار بتبويب General أول.";
      return;
    }
    var v = Number($("prod-price").value) || 0;
    h.textContent = "الزبون رح يشوف: " + (Math.round(v * rate * 100) / 100).toLocaleString("en-US") + " ل.س  (1$ = " + rate.toLocaleString("en-US") + " ل.س)";
  }

  function setCur(c) {
    priceCur = c === "USD" ? "USD" : "SYP";
    document.querySelectorAll(".cur-btn").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-cur") === priceCur);
    });
    $("prod-price-label").textContent = priceCur === "USD" ? "السعر (بالدولار $)" : "السعر (ل.س)";
    updateHint();
  }
  document.querySelectorAll(".cur-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      setCur(b.getAttribute("data-cur"));
    });
  });
  $("prod-price").addEventListener("input", updateHint);

  function resetProductForm() {
    editingProductId = null;
    editingProductRecord = null;
    $("prod-form").reset();
    setCur("SYP");
    $("prod-form-title").textContent = "إضافة منتج جديد (Products)";
    $("prod-submit-btn").textContent = "رفع الصورة وحفظ المنتج";
    $("prod-cancel-btn").classList.add("hidden");
    $("prod-current-img").classList.add("hidden");
    $("prod-current-img-thumb").src = "";
  }

  function startEditProduct(p) {
    editingProductId = p.id;
    editingProductRecord = p;
    $("prod-cat").value = p.category_id || "";
    $("prod-name-ar").value = p.name_ar || "";
    $("prod-name").value = p.name || "";
    var isUsd = p.price_usd !== undefined && p.price_usd !== null;
    setCur(isUsd ? "USD" : "SYP");
    $("prod-price").value = isUsd ? p.price_usd : p.price !== undefined && p.price !== null ? p.price : "";
    updateHint();
    $("prod-tag-ar").value = p.tagline_ar || "";
    $("prod-tag").value = p.tagline || "";
    $("prod-desc-ar").value = p.description_ar || "";
    $("prod-desc").value = p.description || "";
    $("prod-popular").checked = Boolean(p.popular);
    $("prod-file").value = "";

    var existingImg = p.img_url || (Array.isArray(p.images) && p.images[0]) || "";
    if (existingImg) {
      $("prod-current-img").classList.remove("hidden");
      $("prod-current-img-thumb").src = existingImg;
    } else {
      $("prod-current-img").classList.add("hidden");
      $("prod-current-img-thumb").src = "";
    }

    $("prod-form-title").textContent = "تعديل المنتج #" + p.id;
    $("prod-submit-btn").textContent = "حفظ التعديلات";
    $("prod-cancel-btn").classList.remove("hidden");
    setMsg("prod-msg", "", false);
    $("prod-form").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  $("prod-cancel-btn").addEventListener("click", function () {
    resetProductForm();
    setMsg("prod-msg", "", false);
  });

  function renderProductsList() {
    var q = ($("prod-search") ? $("prod-search").value : "").trim().toLowerCase();
    var box = $("prod-list");
    box.innerHTML = "";

    var filtered = allProducts.filter(function (p) {
      if (!q) return true;
      var hay = [p.name_ar, p.name, p.category_id, p.tagline_ar, p.tagline]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    if (!filtered.length) {
      box.innerHTML = '<div class="item-meta" style="padding:10px;">لا توجد منتجات مطابقة.</div>';
      return;
    }

    filtered.forEach(function (p) {
      var img = p.img_url || (Array.isArray(p.images) && p.images[0]) || "";
      var row = document.createElement("div");
      row.className = "row-item";
      row.innerHTML =
        '<div class="row-left">' +
        (img ? '<img class="thumb" src="' + esc(img) + '" alt="">' : '<div class="thumb"></div>') +
        "<div><strong>" +
        esc(p.name_ar || p.name) +
        "</strong>" +
        (p.popular ? ' <span class="badge-pill">★ الأكثر طلباً</span>' : "") +
        '<div class="item-meta">السعر: ' +
        (p.price_usd !== undefined && p.price_usd !== null ? "$" + esc(p.price_usd) : esc(p.price) + " ل.س") +
        (p.category_id ? " • الصنف: " + esc(p.category_id) : "") +
        "</div></div></div>";

      var actions = document.createElement("div");
      actions.className = "row-actions";

      var edit = document.createElement("button");
      edit.type = "button";
      edit.className = "secondary";
      edit.textContent = "تعديل";
      edit.addEventListener("click", function () {
        startEditProduct(p);
      });

      var del = document.createElement("button");
      del.type = "button";
      del.className = "danger";
      del.textContent = "حذف";
      del.addEventListener("click", function () {
        if (!confirm("حذف المنتج؟")) return;
        api("DELETE", "/rest/v1/products?id=eq." + p.id, null, false, function (e2) {
          if (!e2) {
            if (editingProductId === p.id) resetProductForm();
            loadProducts();
          }
        });
      });

      actions.appendChild(edit);
      actions.appendChild(del);
      row.appendChild(actions);
      box.appendChild(row);
    });
  }

  function loadProducts() {
    api("GET", "/rest/v1/products?select=*&order=id.desc", null, false, function (err, rows) {
      if (err) return;
      allProducts = Array.isArray(rows) ? rows : [];
      renderProductsList();
    });
  }

  if ($("prod-search")) {
    $("prod-search").addEventListener("input", renderProductsList);
  }

  $("prod-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var isEditing = editingProductId !== null;
    if (priceCur === "USD" && !(Number(currentConfigData.usdRate) > 0)) return setMsg("prod-msg", "حدد سعر الدولار بتبويب General أول", true);
    setMsg("prod-msg", isEditing ? "جاري حفظ التعديلات..." : "جاري الرفع والحفظ...", false);
    var file = $("prod-file").files[0];

    uploadFile("products", file, function (upErr, imgUrl) {
      if (upErr) return setMsg("prod-msg", upErr, true);

      var prevImg = (editingProductRecord && editingProductRecord.img_url) || null;
      var prevImages = editingProductRecord && Array.isArray(editingProductRecord.images) ? editingProductRecord.images : [];

      var finalImgUrl = imgUrl || (isEditing ? prevImg : null);
      var finalImages = imgUrl ? [imgUrl] : isEditing ? prevImages : [];

      var payload = {
        category_id: $("prod-cat").value,
        name_ar: $("prod-name-ar").value.trim(),
        name: $("prod-name").value.trim(),
        price: priceCur === "USD" ? 0 : Number($("prod-price").value) || 0,
        price_usd: priceCur === "USD" ? Number($("prod-price").value) || 0 : null,
        tagline_ar: $("prod-tag-ar").value.trim(),
        tagline: $("prod-tag").value.trim(),
        description_ar: $("prod-desc-ar").value.trim(),
        description: $("prod-desc").value.trim(),
        img_url: finalImgUrl,
        images: finalImages,
        popular: $("prod-popular").checked,
      };

      if (isEditing) {
        api("PATCH", "/rest/v1/products?id=eq." + editingProductId, payload, false, function (err) {
          if (err) return setMsg("prod-msg", err, true);
          resetProductForm();
          setMsg("prod-msg", "تم تحديث المنتج بنجاح", false);
          loadProducts();
        });
      } else {
        api("POST", "/rest/v1/products", payload, false, function (err) {
          if (err) return setMsg("prod-msg", err, true);
          $("prod-form").reset();
          setMsg("prod-msg", "تم حفظ المنتج بنجاح", false);
          loadProducts();
        });
      }
    });
  });

  /* ---------- Events ---------- */
  function loadEvents() {
    api("GET", "/rest/v1/events?select=*&order=id.desc", null, false, function (err, rows) {
      if (err) return;
      var list = Array.isArray(rows) ? rows : [];
      var box = $("ev-list");
      box.innerHTML = "";
      if (!list.length) {
        box.innerHTML = '<div class="item-meta" style="padding:10px;">لا توجد فعاليات مضافة بعد.</div>';
        return;
      }

      list.forEach(function (ev) {
        var row = document.createElement("div");
        row.className = "row-item";
        row.innerHTML =
          '<div class="row-left">' +
          (ev.img_url ? '<img class="thumb" src="' + esc(ev.img_url) + '" alt="">' : '<div class="thumb"></div>') +
          "<div><strong>" +
          esc(ev.title_ar || ev.title) +
          "</strong>" +
          '<div class="item-meta">' +
          [ev.date, ev.time].filter(Boolean).map(esc).join(" • ") +
          "</div></div></div>";

        var del = document.createElement("button");
        del.type = "button";
        del.className = "danger";
        del.textContent = "حذف";
        del.addEventListener("click", function () {
          if (!confirm("حذف الفعالية؟")) return;
          api("DELETE", "/rest/v1/events?id=eq." + ev.id, null, false, function (e2) {
            if (!e2) loadEvents();
          });
        });
        row.appendChild(del);
        box.appendChild(row);
      });
    });
  }

  $("event-form").addEventListener("submit", function (e) {
    e.preventDefault();
    setMsg("ev-msg", "جاري الحفظ...", false);
    var file = $("ev-file").files[0];
    uploadFile("events", file, function (upErr, imgUrl) {
      if (upErr) return setMsg("ev-msg", upErr, true);
      api(
        "POST",
        "/rest/v1/events",
        {
          title_ar: $("ev-title-ar").value.trim(),
          title: $("ev-title").value.trim(),
          description_ar: $("ev-desc-ar").value.trim(),
          description: $("ev-desc").value.trim(),
          date: $("ev-date").value || null,
          time: $("ev-time").value.trim() || null,
          img_url: imgUrl || null,
        },
        false,
        function (err) {
          if (err) return setMsg("ev-msg", err, true);
          $("event-form").reset();
          setMsg("ev-msg", "تم حفظ الفعالية بنجاح", false);
          loadEvents();
        },
      );
    });
  });

  /* ---------- General (Config) ---------- */
  function fillConfigForm(d) {
    var oh = d.openingHours || {};
    var mp = d.map || {};
    var pr = d.price || {};
    $("cfg-brand").value = d.brand || "";
    $("cfg-lang").value = d.defaultLang || "ar";
    $("cfg-wa").value = d.whatsappNumber || "";
    $("cfg-insta").value = d.instagramUrl || "";
    $("cfg-msg-url").value = d.messengerUrl || "";
    $("cfg-fb").value = d.facebookUrl || "";
    $("cfg-addr-ar").value = (d.address && d.address.ar) || "";
    $("cfg-addr-en").value = (d.address && d.address.en) || "";
    $("cfg-tables").value = d.tablesCount !== undefined ? d.tablesCount : "";
    $("cfg-open").value = oh.open || "";
    $("cfg-close").value = oh.close || "";
    $("cfg-lat").value = mp.lat !== undefined ? mp.lat : "";
    $("cfg-lng").value = mp.lng !== undefined ? mp.lng : "";
    $("cfg-map-url").value = mp.url || "";
    $("cfg-usd-rate").value = d.usdRate !== undefined ? d.usdRate : "";
    $("cfg-divider").value = pr.divider !== undefined ? pr.divider : 1;
    $("cfg-show-old").checked = Boolean(pr.showOld);
  }

  function loadConfig() {
    api("GET", "/rest/v1/config?select=*&order=id.asc&limit=1", null, false, function (err, rows) {
      if (err) return;
      if (Array.isArray(rows) && rows.length > 0) {
        configRowId = rows[0].id;
        currentConfigData = rows[0].data || {};
      } else {
        configRowId = null;
        currentConfigData = {};
      }
      fillConfigForm(currentConfigData);
      updateHint();
    });
  }

  $("cfg-form").addEventListener("submit", function (e) {
    e.preventDefault();
    setMsg("cfg-msg", "جاري الحفظ...", false);
    var nextData = Object.assign({}, currentConfigData, {
      brand: $("cfg-brand").value.trim(),
      defaultLang: $("cfg-lang").value,
      whatsappNumber: $("cfg-wa").value.trim(),
      instagramUrl: $("cfg-insta").value.trim(),
      messengerUrl: $("cfg-msg-url").value.trim(),
      facebookUrl: $("cfg-fb").value.trim(),
      address: { ar: $("cfg-addr-ar").value.trim(), en: $("cfg-addr-en").value.trim() },
      tablesCount: Number($("cfg-tables").value) || 0,
      usdRate: Number($("cfg-usd-rate").value) || 0,
      openingHours: {
        open: $("cfg-open").value.trim(),
        close: $("cfg-close").value.trim(),
      },
      map: {
        lat: Number($("cfg-lat").value) || 0,
        lng: Number($("cfg-lng").value) || 0,
        url: $("cfg-map-url").value.trim(),
      },
      price: {
        divider: Number($("cfg-divider").value) || 1,
        showOld: $("cfg-show-old").checked,
      },
    });

    if (configRowId !== null) {
      api("PATCH", "/rest/v1/config?id=eq." + configRowId, { data: nextData }, false, function (err) {
        if (err) return setMsg("cfg-msg", err, true);
        currentConfigData = nextData;
        updateHint();
        setMsg("cfg-msg", "تم حفظ الإعدادات بنجاح", false);
      });
    } else {
      api("POST", "/rest/v1/config", { data: nextData }, false, function (err, rows) {
        if (err) return setMsg("cfg-msg", err, true);
        if (Array.isArray(rows) && rows[0]) configRowId = rows[0].id;
        currentConfigData = nextData;
        updateHint();
        setMsg("cfg-msg", "تم إنشاء وحفظ الإعدادات بنجاح", false);
      });
    }
  });

  // تعبئة مسبقة للبريد إذا كان محفوظاً، وإظهار اللوحة أو شاشة الدخول
  var initialCreds = getSavedCreds();
  if (initialCreds && $("email")) {
    $("email").value = initialCreds.email;
  }

  if (getSession()) showPanel();
  else showAuth();
})();