import { db } from "./firebase.js";

import {
    collection,
    doc,
    getDoc,
    setDoc,
    addDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    getDocs,
    writeBatch,
    query,
    where
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

/* ==========================================
   AUREUM BOARD
   체험주택 관리
========================================== */

const COLLECTIONS = {
    settings: "houseBoardSettings",
    expenses: "houseBoardExpenses",
    memos: "houseBoardMemos",
    questions: "houseBoardQuestions",
    questionResponses: "houseBoardQuestionResponses",
    surveyQuestions: "houseBoardSurveyQuestions",
    surveyResponses: "houseBoardSurveyResponses",
     foodItems: "houseBoardFoodItems",
    // 물품 구매 요청 (체험 데이터 초기화 대상 아님)
    purchaseRequests: "houseBoardPurchaseRequests"
};

/* ==========================================
   기능 켜기/끄기
   - false 로 두면 메뉴에서 숨겨집니다. (데이터·코드는 그대로 유지)
   - 나중에 다시 쓰려면 true 로 바꾸면 복원됩니다.
========================================== */
const FEATURES = {
    question: false   // 질문하기
};

function applyFeatureFlags() {
    Object.entries(FEATURES).forEach(([viewName, enabled]) => {
        document
            .querySelectorAll(`.nav-item[data-view="${viewName}"]`)
            .forEach((item) => item.classList.toggle("hidden", !enabled));
    });
}

const $ = (id) => document.getElementById(id);

let settings = {
    person1Name: "이용인 1",
    person2Name: "이용인 2",
    startDate: "",
    endDate: "",
    budgets: {
        person1: 0,
        person2: 0,
        company: 0
    }
};

let expenses = [];
let memos = [];
let questions = [];
let foodItems = [];
let purchaseRequests = [];


let surveyQuestions = [];
let surveyResponses = [];

let selectedMemoPerson = "person1";
let selectedSurveyPerson = "person1";

let editingExpenseId = null;

let activeQuestion = null;
let firstQuestionAnswer = null;
let secondQuestionAnswer = null;
let selectedQuestionAnswer = null;

let surveyIndex = 0;
let surveyPendingRating = null;
let surveySessionId = null;

/* ==========================================
   공통 함수
========================================== */

function nowData() {
    const date = new Date();

    return {
        createdAtMs: date.getTime(),
        createdAtText: date.toLocaleString("ko-KR")
    };
}

function formatMoney(value) {
    return Number(value || 0).toLocaleString("ko-KR") + "원";
}

function formatDate(value) {
    if (!value) return "";

    return new Date(value).toLocaleString("ko-KR", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function showMessage(message) {
    alert(message);
}

function setConnectionStatus(message, connected = true) {
    const element = $("connectionStatus");

    if (!element) return;

    element.textContent = message;
    element.style.color = connected ? "#496d55" : "#c75c5c";
}

function getPersonDisplayName(person) {
    const name = String(settings[person + "Name"] || "").trim();

    if (!name || name === "이용인 1" || name === "이용인 2") {
        return person === "person1" ? "이용인 1" : "이용인 2";
    }

    return name;
}

function isPersonNameSet(person) {
    const name = String(settings[person + "Name"] || "").trim();
    return !!name && name !== "이용인 1" && name !== "이용인 2";
}

/* 이용인 이름을 예산 관리 / 이용인 메모 등 화면 전체에 반영 */
function applyPersonNames() {
    ["person1", "person2"].forEach((person) => {
        const name = getPersonDisplayName(person);
        const suffix = person === "person1" ? "1" : "2";

        // 상단 현재 체험
        const headerName = $("headerPerson" + suffix);
        if (headerName) {
            headerName.textContent = isPersonNameSet(person) ? name : "미등록";
        }

        // 예산 관리 카드 제목
        const budgetName = $("budgetPerson" + suffix + "Name");
        if (budgetName) budgetName.textContent = name;

        // 체험 설정 예산 입력 라벨
        const budgetLabel = $(person + "BudgetLabel");
        if (budgetLabel) budgetLabel.textContent = name;

        // 지출 등록 / 지출 내역 필터 선택지
        document
            .querySelectorAll(`#expenseOwner option[value="${person}"], #expenseFilter option[value="${person}"]`)
            .forEach((option) => {
                option.textContent = name;
            });

        // 이용인 메모 / 자립생활 설문 탭
        document
            .querySelectorAll(`#memoPersonTabs [data-person="${person}"], #surveyPersonTabs [data-person="${person}"]`)
            .forEach((tab) => {
                tab.textContent = name;
            });
    });
}

/* 체험 기간 계산 (예: 12월 18일 ~ 12월 20일 (2박 3일)) */
function parseDateOnly(value) {
    if (!value) return null;

    const [year, month, day] = value.split("-").map(Number);
    if (!year || !month || !day) return null;

    return Date.UTC(year, month - 1, day);
}

function formatPeriodText(startValue, endValue) {
    const start = parseDateOnly(startValue);
    const end = parseDateOnly(endValue);

    if (start === null && end === null) return "";

    const format = (ms, withYear = false) => {
        const date = new Date(ms);
        const year = withYear ? `${date.getUTCFullYear()}년 ` : "";
        return `${year}${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일`;
    };

    if (end === null) return `${format(start)}부터`;
    if (start === null) return `${format(end)}까지`;
    if (end < start) return "";

    const withYear =
        new Date(start).getUTCFullYear() !== new Date(end).getUTCFullYear();
    const nights = Math.round((end - start) / 86400000);
    const label = nights === 0 ? "당일" : `${nights}박 ${nights + 1}일`;

    return `${format(start, withYear)} ~ ${format(end, withYear)} (${label})`;
}

function renderExperiencePeriod() {
    const element = $("experiencePeriod");
    if (!element) return;

    const text = formatPeriodText(settings.startDate, settings.endDate);

    element.textContent = text;
    element.classList.toggle("hidden", !text);
}

function renderPeriodPreview() {
    const preview = $("experiencePeriodPreview");
    if (!preview) return;

    const startValue = $("experienceStart")?.value || "";
    const endValue = $("experienceEnd")?.value || "";
    const start = parseDateOnly(startValue);
    const end = parseDateOnly(endValue);

    if (start !== null && end !== null && end < start) {
        preview.textContent = "종료일이 시작일보다 빠릅니다.";
        preview.style.color = "#c75c5c";
        return;
    }

    preview.style.color = "";
    preview.textContent = formatPeriodText(startValue, endValue);
}


/* ==========================================
   화면 이동
========================================== */

function changeView(viewName) {
    // 예전 주소(?view=food)도 주택 관리로 연결
    if (viewName === "food") viewName = "housing";

    // 꺼 둔 기능은 열지 않음
    if (FEATURES[viewName] === false) return;

    const target = $(viewName + "View");

    if (!target) return;

    document.querySelectorAll(".nav-item").forEach((item) => {
        item.classList.toggle(
            "active",
            item.dataset.view === viewName
        );
    });

    document.querySelectorAll(".view").forEach((view) => {
        view.classList.remove("active");
    });

    target.classList.add("active");
}

// 메뉴 버튼 클릭
document.querySelectorAll(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
        changeView(button.dataset.view);
    });
});

applyFeatureFlags();

// URL로 특정 화면 바로 열기
const params = new URLSearchParams(window.location.search);
const initialView = params.get("view");

if (initialView) {
    changeView(initialView);
}



/* ==========================================
   Firebase 실시간 연결
========================================== */

function startRealtimeListeners() {
    onSnapshot(doc(db, COLLECTIONS.settings, "current"), (snapshot) => {
        if (snapshot.exists()) {
            settings = {
                ...settings,
                ...snapshot.data(),
                budgets: {
                    person1: 0,
                    person2: 0,
                    company: 0,
                    ...(snapshot.data().budgets || {})
                }
            };
        }

        renderSettings();
        renderBudget();
    }, (error) => {
        console.error(error);
        setConnectionStatus("연결 오류", false);
    });

    onSnapshot(collection(db, COLLECTIONS.expenses), (snapshot) => {
        expenses = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        expenses.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

        renderBudget();
        renderExpenses();
    });

    onSnapshot(collection(db, COLLECTIONS.memos), (snapshot) => {
        memos = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        memos.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

        renderMemos();
    });

    onSnapshot(collection(db, COLLECTIONS.questions), (snapshot) => {
        questions = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        questions.sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));

        renderQuestionList();
    });

    onSnapshot(collection(db, COLLECTIONS.surveyQuestions), (snapshot) => {
        surveyQuestions = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        surveyQuestions.sort((a, b) => {
            const timeA = a.createdAtMs || 0;
            const timeB = b.createdAtMs || 0;

            if (timeA !== timeB) return timeA - timeB;

            return a.id.localeCompare(b.id);
        });

        renderSurveyQuestions();
    });

    onSnapshot(collection(db, COLLECTIONS.surveyResponses), (snapshot) => {
        surveyResponses = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        renderSurveyResults();
    });
    // 식품 관리 실시간 연결
    onSnapshot(collection(db, COLLECTIONS.foodItems), (snapshot) => {
        foodItems = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        renderFoodItems();
    }, (error) => {
        console.error("식품 데이터 연결 오류:", error);
        showMessage("식품 목록을 불러오지 못했습니다.");
    });

    // 물품 구매 요청 실시간 연결
    onSnapshot(collection(db, COLLECTIONS.purchaseRequests), (snapshot) => {
        purchaseRequests = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        renderPurchaseRequests();
    }, (error) => {
        console.error("구매 요청 데이터 연결 오류:", error);
        showMessage("구매 요청 목록을 불러오지 못했습니다.");
    });

    setConnectionStatus("실시간 연결 중");
}

/* ==========================================
   체험 설정
========================================== */

async function saveSettings() {
    try {
        await setDoc(doc(db, COLLECTIONS.settings, "current"), settings);

        showMessage("체험 설정을 저장했습니다.");
    } catch (error) {
        console.error(error);
        showMessage("설정 저장에 실패했습니다. Firebase 권한을 확인해 주세요.");
    }
}

function renderSettings() {
     // 자립생활 설문 이용인 탭 이름
const displayName1 = getPersonDisplayName("person1");
const displayName2 = getPersonDisplayName("person2");

const surveyTab1 = document.querySelector('#surveyPersonTabs [data-person="person1"]');
const surveyTab2 = document.querySelector('#surveyPersonTabs [data-person="person2"]');

if (surveyTab1) surveyTab1.textContent = displayName1;
if (surveyTab2) surveyTab2.textContent = displayName2;

    // 설정 입력란
    if ($("person1Name")) $("person1Name").value = settings.person1Name || "";
    if ($("person2Name")) $("person2Name").value = settings.person2Name || "";

    if ($("experienceStart")) {
        $("experienceStart").value = settings.startDate || "";
    }

    if ($("experienceEnd")) {
        $("experienceEnd").value = settings.endDate || "";
    }

    renderPeriodPreview();
    renderExperiencePeriod();
    applyPersonNames();

    if ($("person1Budget")) {
        $("person1Budget").value = settings.budgets?.person1 || 0;
    }

    if ($("person2Budget")) {
        $("person2Budget").value = settings.budgets?.person2 || 0;
    }

    if ($("companyBudget")) {
        $("companyBudget").value = settings.budgets?.company || 0;
    }

    // 등록된 지출 내역에도 변경된 이름 반영
    renderExpenses();

    // 진행 중인 설문 대상 이름도 최신 설정 이름으로 반영
    if (surveySessionId && $("surveyCurrentPerson")) {
        $("surveyCurrentPerson").textContent = `현재 설문 대상: ${getPersonDisplayName(selectedSurveyPerson)}`;
    }
}

// 체험 기간 입력 시 바로 몇 박 며칠인지 미리 표시
["experienceStart", "experienceEnd"].forEach((id) => {
    $(id)?.addEventListener("input", renderPeriodPreview);
    $(id)?.addEventListener("change", renderPeriodPreview);
});

// 이용인 이름 입력 시 예산 설정 라벨에 바로 반영
["person1", "person2"].forEach((person) => {
    $(person + "Name")?.addEventListener("input", () => {
        const label = $(person + "BudgetLabel");
        if (!label) return;

        label.textContent =
            $(person + "Name").value.trim() ||
            (person === "person1" ? "이용인 1" : "이용인 2");
    });
});

$("editExperienceBtn")?.addEventListener("click", () => {
    $("experienceSettings")?.classList.toggle("hidden");
});

$("closeSettingsBtn")?.addEventListener("click", () => {
    $("experienceSettings")?.classList.add("hidden");
});

$("saveExperienceBtn")?.addEventListener("click", async () => {
    const person1Budget = Number($("person1Budget")?.value || 0);
    const person2Budget = Number($("person2Budget")?.value || 0);
    const companyBudget = Number($("companyBudget")?.value || 0);

    if (person1Budget < 0 || person2Budget < 0 || companyBudget < 0) {
        showMessage("예산은 0원 이상으로 입력해 주세요.");
        return;
    }

    settings.person1Name = $("person1Name")?.value.trim() || "이용인 1";
    settings.person2Name = $("person2Name")?.value.trim() || "이용인 2";
    const startDate = $("experienceStart")?.value || "";
    const endDate = $("experienceEnd")?.value || "";

    if (startDate && endDate && endDate < startDate) {
        showMessage("종료일은 시작일보다 빠를 수 없습니다.");
        return;
    }

    settings.startDate = startDate;
    settings.endDate = endDate;

    settings.budgets = {
        person1: person1Budget,
        person2: person2Budget,
        company: companyBudget
    };

    await saveSettings();
    renderSettings();
    renderBudget();

    $("experienceSettings")?.classList.add("hidden");
});

/* ==========================================
   예산 관리
========================================== */

function getSpent(owner) {
    return expenses
        .filter((item) => item.owner === owner)
        .reduce((total, item) => total + Number(item.amount || 0), 0);
}

function renderBudget() {
    const owners = ["person1", "person2", "company"];

    owners.forEach((owner) => {
        const initial = Number(settings.budgets?.[owner] || 0);
        const spent = getSpent(owner);
        const balance = initial - spent;

        const initialElement = $(owner + "Initial");
        const spentElement = $(owner + "Spent");
        const balanceElement = $(owner + "Balance");
        const detailBalanceElement = $(owner + "BalanceDetail");

        if (initialElement) initialElement.textContent = formatMoney(initial);
        if (spentElement) spentElement.textContent = formatMoney(spent);
        if (balanceElement) balanceElement.textContent = formatMoney(balance);
        if (detailBalanceElement) detailBalanceElement.textContent = formatMoney(balance);
    });
}

/* ==========================================
   지출 등록 / 수정 / 삭제
========================================== */

$("addExpenseBtn")?.addEventListener("click", async () => {
    const title = $("expenseName")?.value.trim();
    const amount = Number($("expenseAmount")?.value || 0);
    const owner = $("expenseOwner")?.value;

    if (!title) {
        showMessage("지출 항목을 입력해 주세요.");
        return;
    }

    if (amount <= 0) {
        showMessage("지출 금액을 확인해 주세요.");
        return;
    }

    const time = nowData();

    try {
        if (editingExpenseId) {
            await updateDoc(doc(db, COLLECTIONS.expenses, editingExpenseId), {
                title,
                amount,
                owner
            });

            editingExpenseId = null;
            $("addExpenseBtn").textContent = "지출 등록";
        } else {
            await addDoc(collection(db, COLLECTIONS.expenses), {
                title,
                amount,
                owner,
                ...time
            });
        }

        $("expenseName").value = "";
        $("expenseAmount").value = "";
    } catch (error) {
        console.error(error);
        showMessage("지출 저장에 실패했습니다.");
    }
});

function renderExpenses() {
    const list = $("expenseList");
    if (!list) return;

    const filter = $("expenseFilter")?.value || "all";

    const filtered = expenses.filter((item) => {
        return filter === "all" || item.owner === filter;
    });

    if ($("expenseHistoryTotal")) {
        $("expenseHistoryTotal").textContent = expenses.length + "건";
    }

    if (!filtered.length) {
        list.innerHTML = '<div class="empty-state">등록된 지출 내역이 없습니다.</div>';
        return;
    }

    list.innerHTML = filtered.map((item) => {
        const ownerName = {
            person1: settings.person1Name,
            person2: settings.person2Name,
            company: "회사"
        }[item.owner] || "미지정";

        return `
            <div class="expense-item">
                <div>
                    <div class="expense-item-date">${escapeHTML(formatDate(item.createdAtMs))}</div>
                    <div class="expense-item-name">${escapeHTML(item.title)}</div>
                    <div class="expense-item-owner">${escapeHTML(ownerName)}</div>
                </div>
                <div class="expense-item-amount">${formatMoney(item.amount)}</div>
                <div class="item-actions">
                    <button type="button" data-edit-expense="${item.id}">수정</button>
                    <button type="button" data-delete-expense="${item.id}">삭제</button>
                </div>
            </div>
        `;
    }).join("");

    list.querySelectorAll("[data-edit-expense]").forEach((button) => {
        button.addEventListener("click", () => {
            const item = expenses.find((expense) => expense.id === button.dataset.editExpense);
            if (!item) return;

            editingExpenseId = item.id;

            $("expenseName").value = item.title;
            $("expenseAmount").value = item.amount;
            $("expenseOwner").value = item.owner;

            $("addExpenseBtn").textContent = "수정 저장";
            $("expenseName").focus();
        });
    });

    list.querySelectorAll("[data-delete-expense]").forEach((button) => {
        button.addEventListener("click", async () => {
            if (!confirm("이 지출 내역을 삭제할까요?")) return;

            await deleteDoc(doc(db, COLLECTIONS.expenses, button.dataset.deleteExpense));

            if (editingExpenseId === button.dataset.deleteExpense) {
                editingExpenseId = null;
                $("addExpenseBtn").textContent = "지출 등록";
            }
        });
    });
}

$("expenseFilter")?.addEventListener("change", renderExpenses);

$("toggleExpensesBtn")?.addEventListener("click", () => {
    $("expenseHistoryArea")?.classList.toggle("hidden");
});


/* ==========================================
   식품 관리
========================================== */
// 유통기한 연도·월·일 선택 기능
function updateFoodExpiryValue() {
    const year = $("foodExpiryYear").value;
    const month = $("foodExpiryMonth").value;
    const day = $("foodExpiryDay").value;

    if (year && month && day) {
        $("foodExpiry").value =
            `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    } else {
        $("foodExpiry").value = "";
    }
}

// 월에 맞춰 날짜 목록 변경
function updateFoodExpiryDays() {
    const year = Number($("foodExpiryYear").value);
    const month = Number($("foodExpiryMonth").value);
    const daySelect = $("foodExpiryDay");

    const previousDay = daySelect.value;

    daySelect.innerHTML = '<option value="">일</option>';

    if (!year || !month) {
        updateFoodExpiryValue();
        return;
    }

    const lastDay = new Date(year, month, 0).getDate();

    for (let day = 1; day <= lastDay; day++) {
        const option = document.createElement("option");
        option.value = day;
        option.textContent = `${day}일`;
        daySelect.appendChild(option);
    }

    if (previousDay && Number(previousDay) <= lastDay) {
        daySelect.value = previousDay;
    }

    updateFoodExpiryValue();
}

// 날짜 선택 초기화
function initializeFoodExpirySelects() {
    const yearSelect = $("foodExpiryYear");
    const monthSelect = $("foodExpiryMonth");
    const daySelect = $("foodExpiryDay");

    if (!yearSelect || !monthSelect || !daySelect) return;

    const today = new Date();
    const currentYear = today.getFullYear();

    yearSelect.innerHTML = '<option value="">연도</option>';

    // 현재 연도 기준 과거 5년 ~ 미래 10년
    for (let year = currentYear - 5; year <= currentYear + 10; year++) {
        const option = document.createElement("option");
        option.value = year;
        option.textContent = `${year}년`;
        yearSelect.appendChild(option);
    }

    yearSelect.value = String(currentYear);
    monthSelect.value = String(today.getMonth() + 1);

    updateFoodExpiryDays();

    daySelect.value = String(today.getDate());

    updateFoodExpiryValue();

    yearSelect.addEventListener("change", updateFoodExpiryDays);
    monthSelect.addEventListener("change", updateFoodExpiryDays);
    daySelect.addEventListener("change", updateFoodExpiryValue);
}

// 일자 종류 (유통기한 / 제조일자 / 구매일자)
const FOOD_DATE_LABELS = {
    expiry: "유통기한",
    manufacture: "제조일자",
    purchase: "구매일자"
};

const FOOD_DATE_SHORT = {
    expiry: "유통",
    manufacture: "제조",
    purchase: "구매"
};

let foodDateType = "expiry";
let editingFoodId = null;

// 오늘 날짜로 채우기
function fillFoodDateToday() {
    const today = new Date();

    $("foodExpiryYear").value = String(today.getFullYear());
    $("foodExpiryMonth").value = String(today.getMonth() + 1);

    updateFoodExpiryDays();

    $("foodExpiryDay").value = String(today.getDate());

    updateFoodExpiryValue();
}

// 일자 비우기
function clearFoodDateSelects() {
    $("foodExpiryYear").value = "";
    $("foodExpiryMonth").value = "";

    updateFoodExpiryDays();
    updateFoodExpiryValue();
}

// 현재 선택된 일자가 오늘(기본값)인지 확인
function isFoodDateToday() {
    const today = new Date();

    return $("foodExpiryYear").value === String(today.getFullYear())
        && $("foodExpiryMonth").value === String(today.getMonth() + 1)
        && $("foodExpiryDay").value === String(today.getDate());
}

// 일자 종류 변경
function setFoodDateType(type) {
    const previousType = foodDateType;
    foodDateType = type;

    document.querySelectorAll("[data-food-date-type]").forEach((button) => {
        button.classList.toggle(
            "active",
            button.dataset.foodDateType === type
        );
    });

    const isExpiry = type === "expiry";

    $("foodDateClearBtn")?.classList.toggle("hidden", isExpiry);

    if ($("foodDateHint")) {
        $("foodDateHint").textContent = isExpiry
            ? "유통기한은 꼭 선택해 주세요."
            : `${FOOD_DATE_LABELS[type]}는 비워 두어도 등록됩니다.`;
    }

    if (previousType === type) return;

    if (isExpiry) {
        // 유통기한은 필수라서 비어 있으면 오늘 날짜로 채움
        if (!$("foodExpiry").value) {
            fillFoodDateToday();
        }
    } else if (isFoodDateToday()) {
        // 기본값(오늘) 그대로면 비워 둠
        clearFoodDateSelects();
    }
}

// 일자 종류 버튼 연결
function initializeFoodDateTypeButtons() {
    document.querySelectorAll("[data-food-date-type]").forEach((button) => {
        button.addEventListener("click", () => {
            setFoodDateType(button.dataset.foodDateType);
        });
    });

    $("foodDateClearBtn")?.addEventListener("click", clearFoodDateSelects);

    setFoodDateType("expiry");
}

// 등록 후 일자 초기화
function resetFoodExpirySelects() {
    if (foodDateType === "expiry") {
        fillFoodDateToday();
    } else {
        clearFoodDateSelects();
    }
}

// 식품 등록
$("addFoodBtn")?.addEventListener("click", async () => {
    const name = $("foodName")?.value.trim();
    const quantity = Number($("foodQuantity")?.value);
    const storage = $("foodStorage")?.value;
    const memo = $("foodMemo")?.value.trim() || "";

    const dateType = foodDateType;
    const dateValue = $("foodExpiry")?.value || "";
    const dateLabel = FOOD_DATE_LABELS[dateType];

    const selectedCount = [
        $("foodExpiryYear").value,
        $("foodExpiryMonth").value,
        $("foodExpiryDay").value
    ].filter(Boolean).length;

    if (!name) {
        showMessage("상품명을 입력해 주세요.");
        return;
    }

    if (!Number.isInteger(quantity) || quantity < 1) {
        showMessage("수량은 1개 이상 입력해 주세요.");
        return;
    }

    if (dateType === "expiry" && !dateValue) {
        showMessage("유통기한을 선택해 주세요.");
        return;
    }

    // 연도·월·일 중 일부만 선택된 경우
    if (selectedCount > 0 && selectedCount < 3) {
        showMessage(
            `${dateLabel}의 연도·월·일을 모두 선택하거나 '일자 비우기'를 눌러 주세요.`
        );
        return;
    }

    const foodData = {
        name,
        quantity,
        dateType,
        dateValue,
        // 기존 데이터와의 호환을 위해 유통기한일 때만 같이 저장
        expirationDate: dateType === "expiry" ? dateValue : "",
        memo,
        storage
    };

    const editingId = editingFoodId;

    try {
        if (editingId) {
            // 수정 저장
            await updateDoc(
                doc(db, COLLECTIONS.foodItems, editingId),
                foodData
            );

            resetFoodForm();
            scrollToFoodItem(editingId);
        } else {
            // 새 식품 등록
            await addDoc(collection(db, COLLECTIONS.foodItems), {
                ...foodData,
                ...nowData()
            });

            resetFoodForm();
        }

    } catch (error) {
        console.error(error);
        showMessage(
            editingId
                ? "식품 수정에 실패했습니다."
                : "식품 등록에 실패했습니다."
        );
    }
});


// ---- 식품 수정 ----

// 저장된 날짜(YYYY-MM-DD)를 선택칸에 채우기
function setFoodDateSelects(value) {
    if (!value) {
        clearFoodDateSelects();
        return;
    }

    const [year, month, day] = value.split("-").map(Number);
    const yearSelect = $("foodExpiryYear");

    // 선택 범위 밖의 연도면 항목을 추가
    if (![...yearSelect.options].some((o) => o.value === String(year))) {
        const option = document.createElement("option");
        option.value = year;
        option.textContent = `${year}년`;
        yearSelect.appendChild(option);
    }

    yearSelect.value = String(year);
    $("foodExpiryMonth").value = String(month);

    updateFoodExpiryDays();

    $("foodExpiryDay").value = String(day);

    updateFoodExpiryValue();
}

// 등록 칸을 "등록" 상태로 되돌리기
function resetFoodForm() {
    editingFoodId = null;

    $("foodName").value = "";
    $("foodQuantity").value = "";
    $("foodMemo").value = "";
    $("foodStorage").value = "fridge";

    $("foodFormTitle").textContent = "식품 등록";
    $("addFoodBtn").textContent = "식품 등록";
    $("cancelFoodEditBtn").classList.add("hidden");

    resetFoodExpirySelects();
}

// 수정할 식품을 등록 칸에 불러오기
function startFoodEdit(item) {
    editingFoodId = item.id;

    const { type, value } = getFoodDate(item);

    $("foodName").value = item.name || "";
    $("foodQuantity").value = item.quantity ?? "";
    $("foodMemo").value = item.memo || "";
    $("foodStorage").value = item.storage || "fridge";

    setFoodDateType(type);
    setFoodDateSelects(value);

    $("foodFormTitle").textContent = "식품 수정";
    $("addFoodBtn").textContent = "수정 저장";
    $("cancelFoodEditBtn").classList.remove("hidden");

    $("foodFormTitle").scrollIntoView({ behavior: "smooth", block: "start" });
}

// 수정 취소
$("cancelFoodEditBtn")?.addEventListener("click", () => {
    const id = editingFoodId;

    resetFoodForm();

    if (id) scrollToFoodItem(id);
});

// 수정한 식품 위치로 돌아가기
function scrollToFoodItem(id) {
    setTimeout(() => {
        document
            .querySelector(`[data-food-id="${id}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 300);
}


// 날짜 표시 (26.12.05 형태로 짧게)
function formatFoodDate(value) {
    if (!value) return "";

    const parts = value.split("-");
    return `${parts[0].slice(2)}.${parts[1]}.${parts[2]}`;
}


// 기존 데이터(일자 종류가 없는 데이터)는 유통기한으로 처리
function getFoodDate(item) {
    const type = item.dateType || "expiry";
    const value = type === "expiry"
        ? (item.expirationDate || item.dateValue || "")
        : (item.dateValue || "");

    return { type, value };
}


// 유통기한까지 남은 날짜 계산
function getFoodExpiryInfo(value) {
    if (!value) return null;

    const [year, month, day] = value.split("-").map(Number);

    const expiry = new Date(year, month - 1, day);
    const today = new Date();

    today.setHours(0, 0, 0, 0);

    const difference = expiry.getTime() - today.getTime();
    const days = Math.round(difference / (1000 * 60 * 60 * 24));

    if (days < 0) {
        return {
            text: "기한 경과",
            className: "food-expired"
        };
    }

    if (days <= 3) {
        return {
            text: days === 0 ? "오늘까지" : `${days}일 남음`,
            className: "food-soon"
        };
    }

    return {
        text: `${days}일 남음`,
        className: ""
    };
}


// 제조·구매일자로부터 지난 날짜 계산
function getFoodElapsedInfo(value) {
    if (!value) return null;

    const [year, month, day] = value.split("-").map(Number);

    const date = new Date(year, month - 1, day);
    const today = new Date();

    today.setHours(0, 0, 0, 0);

    const days = Math.round(
        (today.getTime() - date.getTime()) / (1000 * 60 * 60 * 24)
    );

    if (days < 0) return null;

    return {
        text: days === 0 ? "오늘" : `${days}일 경과`,
        className: "food-neutral"
    };
}


// 식품 목록 표시
function renderFoodItems() {
    const fridgeList = $("fridgeFoodList");
    const roomList = $("roomFoodList");

    if (!fridgeList || !roomList) return;

    // 정렬: 유통기한 빠른 순 → 제조/구매일자 오래된 순 → 일자 없음
    function sortKey(item) {
        const { type, value } = getFoodDate(item);

        if (!value) return "2";
        return (type === "expiry" ? "0" : "1") + value;
    }

    const sortedItems = [...foodItems].sort((a, b) => {
        return sortKey(a).localeCompare(sortKey(b));
    });

    const fridgeItems = sortedItems.filter(
        (item) => item.storage === "fridge"
    );

    const freezerItems = sortedItems.filter(
        (item) => item.storage === "freezer"
    );

    const roomItems = sortedItems.filter(
        (item) => item.storage === "room"
    );

    // 보관 장소별 개수 표시
    if ($("fridgeFoodCount")) {
        // 냉장 칸 아래에 냉동 식품이 함께 표시됨
        const fridgeTotal = fridgeItems.length + freezerItems.length;

        $("fridgeFoodCount").textContent = freezerItems.length
            ? `${fridgeTotal}개 (❄️ ${freezerItems.length})`
            : `${fridgeTotal}개`;
    }

    if ($("roomFoodCount")) {
        $("roomFoodCount").textContent = `${roomItems.length}개`;
    }

    // 목록 생성 (한 항목을 2줄로 압축)
    function makeFoodList(items) {
        if (!items.length) {
            return '<div class="empty-state">등록된 식품이 없습니다.</div>';
        }

        return items.map((item) => {
            const { type, value } = getFoodDate(item);

            const badge = type === "expiry"
                ? getFoodExpiryInfo(value)
                : getFoodElapsedInfo(value);

            const icon = !badge ? "" :
                badge.className === "food-expired" ? "🔴 " :
                badge.className === "food-soon" ? "🟠 " :
                badge.className === "food-neutral" ? "" : "🟢 ";

            const dateText = value
                ? `${FOOD_DATE_SHORT[type]} ${formatFoodDate(value)}`
                : "";

            const memoText = item.memo
                ? `<div class="food-memo">📝 ${escapeHTML(item.memo)}</div>`
                : "";

            return `
                <div class="record-item food-item ${item.storage === "freezer" ? "food-freezer" : ""}"
                     data-food-id="${item.id}">
                    <div class="food-main">
                        <div class="food-line">
                            <span class="food-name">${item.storage === "freezer" ? "❄️ " : ""}${escapeHTML(item.name)}</span>
                            <span class="food-qty">${escapeHTML(item.quantity)}개</span>
                            ${badge ? `
                                <span class="food-expiry-badge ${badge.className}">
                                    ${icon}${escapeHTML(badge.text)}
                                </span>
                            ` : ""}
                        </div>

                        ${dateText ? `
                            <div class="food-date-text">${escapeHTML(dateText)}</div>
                        ` : ""}

                        ${memoText}
                    </div>

                    <div class="item-actions">
                        <button type="button" data-edit-food="${item.id}">
                            수량
                        </button>

                        <button type="button" data-modify-food="${item.id}">
                            수정
                        </button>

                        <button type="button"
                            class="delete-btn"
                            data-delete-food="${item.id}">
                            폐기
                        </button>
                    </div>
                </div>
            `;
        }).join("");
    }

    // 냉장 식품 아래에 냉동 식품을 이어서 표시
    fridgeList.innerHTML = makeFoodList([...fridgeItems, ...freezerItems]);
    roomList.innerHTML = makeFoodList(roomItems);

    // 수량 수정
    document.querySelectorAll("[data-edit-food]").forEach((button) => {
        button.addEventListener("click", async () => {
            const item = foodItems.find(
                (food) => food.id === button.dataset.editFood
            );

            if (!item) return;

            const value = prompt(
                `${item.name}\n현재 수량: ${item.quantity}개\n\n남은 수량을 입력해 주세요. (0개 입력 시 삭제)`,
                item.quantity
            );

            if (value === null) return;

            const quantity = Number(value);

            if (!Number.isInteger(quantity) || quantity < 0) {
                showMessage("수량은 0 이상의 정수로 입력해 주세요.");
                return;
            }

            try {
                if (quantity === 0) {
                    if (!confirm("수량이 0개입니다. 목록에서 삭제할까요?")) {
                        return;
                    }

                    await deleteDoc(
                        doc(db, COLLECTIONS.foodItems, item.id)
                    );
                } else {
                    await updateDoc(
                        doc(db, COLLECTIONS.foodItems, item.id),
                        { quantity }
                    );
                }

            } catch (error) {
                console.error(error);
                showMessage("수량 수정에 실패했습니다.");
            }
        });
    });

    // 식품 수정 (등록 칸으로 불러오기)
    document.querySelectorAll("[data-modify-food]").forEach((button) => {
        button.addEventListener("click", () => {
            const item = foodItems.find(
                (food) => food.id === button.dataset.modifyFood
            );

            if (item) startFoodEdit(item);
        });
    });

    // 식품 폐기
    document.querySelectorAll("[data-delete-food]").forEach((button) => {
        button.addEventListener("click", async () => {
            const item = foodItems.find(
                (food) => food.id === button.dataset.deleteFood
            );

            if (!item) return;

            if (!confirm(`${item.name}을(를) 폐기할까요?`)) {
                return;
            }

            try {
                await deleteDoc(
                    doc(db, COLLECTIONS.foodItems, item.id)
                );

                // 수정 중이던 식품을 폐기한 경우 수정 상태 해제
                if (editingFoodId === item.id) resetFoodForm();
            } catch (error) {
                console.error(error);
                showMessage("식품 삭제에 실패했습니다.");
            }
        });
    });
}


/* ==========================================
   이용인 메모
========================================== */

document.querySelectorAll("#memoPersonTabs .person-tab").forEach((button) => {
    button.addEventListener("click", () => {
        selectedMemoPerson = button.dataset.person;

        document.querySelectorAll("#memoPersonTabs .person-tab").forEach((item) => {
            item.classList.remove("active");
        });

        button.classList.add("active");
        renderMemos();
    });
});

$("addMemoBtn")?.addEventListener("click", async () => {
    const category = $("memoCategory")?.value || "기타";
    const content = $("memoContent")?.value.trim();

    if (!content) {
        showMessage("메모 내용을 입력해 주세요.");
        return;
    }

    try {
        await addDoc(collection(db, COLLECTIONS.memos), {
            person: selectedMemoPerson,
            category,
            content,
            ...nowData()
        });

        $("memoContent").value = "";
    } catch (error) {
        console.error(error);
        showMessage("메모 저장에 실패했습니다.");
    }
});

function renderMemos() {
    const list = $("memoList");
    if (!list) return;

    const filtered = memos.filter((item) => item.person === selectedMemoPerson);

    if (!filtered.length) {
        list.innerHTML = '<div class="empty-state">등록된 메모가 없습니다.</div>';
        return;
    }

    list.innerHTML = filtered.map((item) => `
        <div class="record-item">
            <div class="record-date">${escapeHTML(formatDate(item.createdAtMs))}</div>
            <div class="record-category">${escapeHTML(item.category)}</div>
            <div class="record-content">${escapeHTML(item.content).replace(/\n/g, "<br>")}</div>
            <div class="item-actions">
                <button type="button" data-edit-memo="${item.id}">수정</button>
                <button type="button" data-delete-memo="${item.id}">삭제</button>
            </div>
        </div>
    `).join("");

    list.querySelectorAll("[data-edit-memo]").forEach((button) => {
        button.addEventListener("click", async () => {
            const item = memos.find((memo) => memo.id === button.dataset.editMemo);
            if (!item) return;

            const content = prompt("메모 내용을 수정해 주세요.", item.content);
            if (content === null || !content.trim()) return;

            await updateDoc(doc(db, COLLECTIONS.memos, item.id), {
                content: content.trim()
            });
        });
    });

    list.querySelectorAll("[data-delete-memo]").forEach((button) => {
        button.addEventListener("click", async () => {
            if (!confirm("이 메모를 삭제할까요?")) return;

            await deleteDoc(doc(db, COLLECTIONS.memos, button.dataset.deleteMemo));
        });
    });
}

/* ==========================================
   질문하기 - 질문 등록
========================================== */

$("addQuestionOptionBtn")?.addEventListener("click", () => {
    const container = $("questionOptions");
    if (!container) return;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "question-option-input";
    input.placeholder = "선택지 입력";

    container.appendChild(input);
});

$("saveQuestionBtn")?.addEventListener("click", async () => {
    const title = $("questionTitle")?.value.trim();

    const options = [...document.querySelectorAll(".question-option-input")]
        .map((input) => input.value.trim())
        .filter(Boolean);

    if (!title || options.length < 2) {
        showMessage("질문과 선택지를 2개 이상 입력해 주세요.");
        return;
    }

    try {
        await addDoc(collection(db, COLLECTIONS.questions), {
            title,
            options,
            ...nowData()
        });

        $("questionTitle").value = "";

        document.querySelectorAll(".question-option-input").forEach((input, index) => {
            if (index < 2) input.value = "";
            else input.remove();
        });

        showMessage("질문을 저장했습니다.");
    } catch (error) {
        console.error(error);
        showMessage("질문 저장에 실패했습니다.");
    }
});

function renderQuestionList() {
    const list = $("savedQuestionList");
    if (!list) return;

    if (!questions.length) {
        list.innerHTML = '<div class="empty-state">등록된 질문이 없습니다.</div>';
        return;
    }

    list.innerHTML = questions.map((item) => `
        <div class="saved-question-item">
            <strong>${escapeHTML(item.title)}</strong>
            <div class="saved-question-options">
                ${item.options.map((option) => `<span>${escapeHTML(option)}</span>`).join(" · ")}
            </div>
            <div class="item-actions">
                <button type="button" data-play-question="${item.id}">질문하기</button>
                <button type="button" data-edit-question="${item.id}">수정</button>
                <button type="button" data-delete-question="${item.id}">삭제</button>
            </div>
        </div>
    `).join("");

    list.querySelectorAll("[data-play-question]").forEach((button) => {
        button.addEventListener("click", () => {
            const item = questions.find((question) => question.id === button.dataset.playQuestion);
            if (item) openQuestion(item);
        });
    });

    list.querySelectorAll("[data-edit-question]").forEach((button) => {
        button.addEventListener("click", async () => {
            const item = questions.find((question) => question.id === button.dataset.editQuestion);
            if (!item) return;

            const title = prompt("질문을 수정해 주세요.", item.title);
            if (title === null || !title.trim()) return;

            const optionsText = prompt(
                "선택지를 쉼표(,)로 구분해 입력해 주세요.",
                item.options.join(", ")
            );

            if (optionsText === null) return;

            const options = optionsText.split(",").map((value) => value.trim()).filter(Boolean);

            if (options.length < 2) {
                showMessage("선택지는 2개 이상 필요합니다.");
                return;
            }

            await updateDoc(doc(db, COLLECTIONS.questions, item.id), {
                title: title.trim(),
                options
            });
        });
    });

    list.querySelectorAll("[data-delete-question]").forEach((button) => {
        button.addEventListener("click", async () => {
            if (!confirm("이 질문을 삭제할까요?")) return;

            await deleteDoc(doc(db, COLLECTIONS.questions, button.dataset.deleteQuestion));
        });
    });
}

/* ==========================================
   질문하기 - 응답 진행
========================================== */

function openQuestion(question) {
    activeQuestion = question;
    firstQuestionAnswer = null;
    secondQuestionAnswer = null;
    selectedQuestionAnswer = null;

    if ($("questionPlayArea")) {
        $("questionPlayArea").classList.remove("hidden");
    }

    showQuestionOptions(question.options, 1);
}

function showQuestionOptions(options, round) {
    selectedQuestionAnswer = null;

    $("activeQuestionTitle").textContent = activeQuestion.title;
    $("questionProgress").textContent = "";

    const container = $("activeQuestionOptions");

    container.innerHTML = options.map((option, index) => `
        <button type="button" class="answer-option" data-answer="${index}">
            ${escapeHTML(option)}
        </button>
    `).join("");

    container.querySelectorAll(".answer-option").forEach((button) => {
        button.addEventListener("click", () => {
            container.querySelectorAll(".answer-option").forEach((item) => {
                item.classList.remove("selected");
            });

            button.classList.add("selected");
            selectedQuestionAnswer = options[Number(button.dataset.answer)];
        });
    });

    $("questionResult")?.classList.add("hidden");
    $("shuffleQuestionBtn")?.classList.toggle("hidden", round !== 1);
    $("confirmQuestionBtn")?.classList.remove("hidden");
}

$("closeQuestionPlayBtn")?.addEventListener("click", () => {
    $("questionPlayArea")?.classList.add("hidden");
});

$("confirmQuestionBtn")?.addEventListener("click", () => {
    if (!activeQuestion || !selectedQuestionAnswer) {
        showMessage("선택지를 먼저 눌러 주세요.");
        return;
    }

    // 첫 번째 응답
    if (!firstQuestionAnswer) {
        firstQuestionAnswer = selectedQuestionAnswer;

        $("questionResult").textContent =
            "첫 번째 응답: " + firstQuestionAnswer;

        $("questionResult")?.classList.remove("hidden");
        $("confirmQuestionBtn").classList.add("hidden");
        $("shuffleQuestionBtn").classList.remove("hidden");

        return;
    }

    // 두 번째 응답
    secondQuestionAnswer = selectedQuestionAnswer;

    $("questionResult").innerHTML = `
        <div>첫 번째 응답: <strong>${escapeHTML(firstQuestionAnswer)}</strong></div>
        <div>두 번째 응답: <strong>${escapeHTML(secondQuestionAnswer)}</strong></div>
    `;

    $("questionResult").classList.remove("hidden");
    $("confirmQuestionBtn").classList.add("hidden");
    $("shuffleQuestionBtn").classList.add("hidden");

    showMessage("두 번의 선택을 확인했습니다.");
});

$("shuffleQuestionBtn")?.addEventListener("click", () => {
    if (!firstQuestionAnswer || !activeQuestion) return;

    const shuffled = [...activeQuestion.options];

    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    showQuestionOptions(shuffled, 2);
});

/* ==========================================
   자립생활 설문 - 질문 관리
========================================== */

function renderSurveyQuestions() {
    const list = $("surveyQuestionList");
    if (!list) return;

    const input = $("surveyTitle");

    if (input) {
    input.placeholder = `${surveyQuestions.length + 1}번 질문을 등록하세요.`;
}

    if (!surveyQuestions.length) {
        list.innerHTML = '<div class="empty-state">등록된 설문 질문이 없습니다.</div>';
        return;
    }

    list.innerHTML = surveyQuestions.map((item, index) => `
        <div class="saved-question-item">
            <strong>${index + 1}. ${escapeHTML(item.question)}</strong>
            <div class="item-actions">
                <button type="button" data-edit-survey="${item.id}">수정</button>
                <button type="button" data-delete-survey="${item.id}">삭제</button>
            </div>
        </div>
    `).join("");

    list.querySelectorAll("[data-edit-survey]").forEach((button) => {
        button.addEventListener("click", async () => {
            const item = surveyQuestions.find(
                (question) => question.id === button.dataset.editSurvey
            );

            if (!item) return;

            const value = prompt("설문 질문을 수정해 주세요.", item.question);

            if (value === null || !value.trim()) return;

            await updateDoc(doc(db, COLLECTIONS.surveyQuestions, item.id), {
                question: value.trim()
            });
        });
    });

    list.querySelectorAll("[data-delete-survey]").forEach((button) => {
        button.addEventListener("click", async () => {
            if (!confirm("이 설문 질문을 삭제할까요?")) return;

            await deleteDoc(
                doc(db, COLLECTIONS.surveyQuestions, button.dataset.deleteSurvey)
            );
        });
    });
}

// 설문 질문 관리 펼치기 / 접기
$("toggleSurveyManagementBtn")?.addEventListener("click", () => {
    const area = $("surveyManagementArea");
    const button = $("toggleSurveyManagementBtn");

    if (!area || !button) return;

    area.classList.toggle("hidden");

    button.textContent = area.classList.contains("hidden")
        ? "+"
        : "-";
});

$("addSurveyQuestionBtn")?.addEventListener("click", async () => {
    const input = $("surveyTitle");
    const question = input?.value.trim();

    if (!question) {
        showMessage("설문 질문을 입력해 주세요.");
        return;
    }

    try {
        await addDoc(collection(db, COLLECTIONS.surveyQuestions), {
            question,
            ...nowData()
        });

        input.value = "";
        input.focus();

    } catch (error) {
        console.error(error);
        showMessage("설문 질문 저장에 실패했습니다.");
    }
});

/* ==========================================
   자립생활 설문 - 응답 진행
========================================== */

document.querySelectorAll(".rating-button").forEach((button) => {
    button.addEventListener("click", () => {
        surveyPendingRating = Number(button.dataset.rating);

        document.querySelectorAll(".rating-button").forEach((item) => {
            item.classList.remove("selected");
        });

        button.classList.add("selected");
    });
});

// 설문 이용인 선택 탭
document.querySelectorAll("#surveyPersonTabs .person-tab").forEach((button) => {
    button.addEventListener("click", () => {
        // 설문 진행 중에는 대상 변경 방지
        if (surveySessionId) return;

        selectedSurveyPerson = button.dataset.person;

        document.querySelectorAll("#surveyPersonTabs .person-tab").forEach((item) => {
            item.classList.toggle(
                "active",
                item.dataset.person === selectedSurveyPerson
            );
        });

        renderSurveyResults();
    });
});

$("startSurveyBtn")?.addEventListener("click", async () => {
    if (!surveyQuestions.length) {
        showMessage("체험 설정에서 설문 질문을 먼저 등록해 주세요.");
        return;
    }

    try {
        // 선택한 이용인의 기존 응답 불러오기
        const responseQuery = query(
            collection(db, COLLECTIONS.surveyResponses),
            where("person", "==", selectedSurveyPerson)
        );

        const responseSnapshot = await getDocs(responseQuery);

        const answeredQuestionIds = new Set(
            responseSnapshot.docs.map((item) => item.data().questionId)
        );

        // 첫 번째 미응답 질문 찾기
        const firstUnansweredIndex = surveyQuestions.findIndex(
            (item) => !answeredQuestionIds.has(item.id)
        );

        if (firstUnansweredIndex === -1) {
            showMessage("선택한 이용인의 설문이 모두 완료되었습니다.\n저장된 결과에서 답변을 수정할 수 있습니다.");
            return;
        }

        surveySessionId = Date.now().toString();
        surveyIndex = firstUnansweredIndex;
        surveyPendingRating = null;

        // 설문 진행 중 이용인 탭 잠금
        document.querySelectorAll("#surveyPersonTabs .person-tab").forEach((button) => {
            button.disabled = true;
        });

        renderSurveyResults();

        $("surveySetupArea")?.classList.add("hidden");
        $("surveyPlayArea")?.classList.remove("hidden");
        $("startSurveyBtn")?.classList.add("hidden");

        $("surveyCurrentPerson").textContent =
            `현재 설문 대상: ${getPersonDisplayName(selectedSurveyPerson)}`;

        showSurveyQuestion();

    } catch (error) {
        console.error(error);
        showMessage("기존 설문 응답을 불러오지 못했습니다.");
    }
});;

// 설문 나가기 버튼 자동 생성
function createSurveyExitButton() {
    const area = $("surveyPlayArea");

    if (!area || $("exitSurveyBtn")) return;

    const button = document.createElement("button");

    button.id = "exitSurveyBtn";
    button.type = "button";
    button.textContent = "설문 나가기";

    button.style.cssText = `
        width:100%;
        margin-top:15px;
        padding:12px;
        border:1px solid #ccc;
        border-radius:10px;
        background:#fff;
        color:#555;
        font-weight:700;
        cursor:pointer;
    `;

    area.appendChild(button);

    button.addEventListener("click", () => {
        if (!confirm("설문을 중단하고 나가시겠습니까?\n\n지금까지 저장한 답변은 유지됩니다.")) {
            return;
        }

        surveyPendingRating = null;
        surveySessionId = null;

        document.querySelectorAll("#surveyPersonTabs .person-tab").forEach((button) => {
    button.disabled = false;
});

        document.querySelectorAll(".rating-button").forEach((item) => {
            item.classList.remove("selected");
        });

        $("surveyPlayArea")?.classList.add("hidden");
        $("surveySetupArea")?.classList.remove("hidden");
        $("startSurveyBtn")?.classList.remove("hidden");

        if ($("activeSurveyQuestion")) {
            $("activeSurveyQuestion").textContent = "";
        }

        if ($("surveyCurrentPerson")) {
            $("surveyCurrentPerson").textContent = "";
        }

        showMessage("설문을 중단했습니다.\n다시 시작하면 이어서 진행합니다.");
    });
}

function showSurveyQuestion() {
    if (surveyIndex >= surveyQuestions.length) {
        $("surveyPlayArea")?.classList.add("hidden");
        $("surveySetupArea")?.classList.remove("hidden");
        $("startSurveyBtn")?.classList.remove("hidden");

        if ($("surveyProgress")) {
            $("surveyProgress").textContent = "1/" + surveyQuestions.length;
        }

        if ($("activeSurveyQuestion")) {
            $("activeSurveyQuestion").textContent = "";
        }

        if ($("surveyCurrentPerson")) {
            $("surveyCurrentPerson").textContent = "";
        }

        $("nextSurveyQuestionBtn").textContent = "다음 질문";

        surveyPendingRating = null;
        surveySessionId = null;

        document.querySelectorAll("#surveyPersonTabs .person-tab").forEach((button) => {
    button.disabled = false;
});

        document.querySelectorAll(".rating-button").forEach((button) => {
            button.classList.remove("selected");
        });

        showMessage("설문 응답이 모두 저장되었습니다.");
        return;
    }

    const item = surveyQuestions[surveyIndex];

    $("activeSurveyQuestion").textContent =
        `${surveyIndex + 1}. ${item.question}`;

    $("surveyProgress").textContent =
        `${surveyIndex + 1}/${surveyQuestions.length}`;

    $("nextSurveyQuestionBtn").textContent =
        surveyIndex === surveyQuestions.length - 1
            ? "설문 완료"
            : "다음 질문";

    surveyPendingRating = null;

    document.querySelectorAll(".rating-button").forEach((button) => {
        button.classList.remove("selected");
    });
}

$("nextSurveyQuestionBtn")?.addEventListener("click", async () => {
    if (surveyPendingRating === null) {
        showMessage("응답 점수를 선택해 주세요.");
        return;
    }

    const item = surveyQuestions[surveyIndex];

    if (!item) return;

    try {
        const responseData = {
            person: selectedSurveyPerson,
            sessionId: surveySessionId,
            questionId: item.id,
            questionText: item.question,
            questionNumber: surveyIndex + 1,
            rating: surveyPendingRating,
            ...nowData()
        };

        // 같은 이용인 + 같은 질문의 기존 응답 검색
        const existingQuery = query(
            collection(db, COLLECTIONS.surveyResponses),
            where("person", "==", selectedSurveyPerson),
            where("questionId", "==", item.id)
        );

        const existingSnapshot = await getDocs(existingQuery);

        // 해당 질문의 고정 문서 ID
        const responseId = `${selectedSurveyPerson}_${item.id}`;
        const responseRef = doc(
            db,
            COLLECTIONS.surveyResponses,
            responseId
        );

        const batch = writeBatch(db);

        // 기존 중복 응답 삭제
        existingSnapshot.docs.forEach((existingDoc) => {
            if (existingDoc.id !== responseId) {
                batch.delete(existingDoc.ref);
            }
        });

        // 기존 응답이 있으면 갱신, 없으면 새로 저장
        batch.set(responseRef, responseData);

        await batch.commit();

        surveyIndex++;
        surveyPendingRating = null;

        showSurveyQuestion();

    } catch (error) {
        console.error(error);
        showMessage("설문 응답 저장에 실패했습니다.");
    }
});

/* ==========================================
   설문 결과
========================================== */

function renderSurveyResults() {
    const container = $("surveyResults");
    if (!container) return;

    // 이용인별로 질문마다 가장 최근 응답 하나만 표시
    const latestResponses = new Map();

    surveyResponses
        .filter((item) => item.person === selectedSurveyPerson)
        .forEach((item) => {
            const existing = latestResponses.get(item.questionId);

            if (!existing || (item.createdAtMs || 0) > (existing.createdAtMs || 0)) {
                latestResponses.set(item.questionId, item);
            }
        });

    const filtered = [...latestResponses.values()]
        .sort((a, b) => (a.questionNumber || 0) - (b.questionNumber || 0));

    if (!filtered.length) {
        container.innerHTML = '<div class="empty-state">저장된 설문 결과가 없습니다.</div>';
        return;
    }

    const ratingLabels = {
        1: "😞 매우 싫어요",
        2: "🙁 싫어요",
        3: "😐 보통이에요",
        4: "🙂 좋아요",
        5: "😄 매우 좋아요"
    };

    container.innerHTML = filtered.map((item) => `
        <div class="survey-result-item">
            <strong>${escapeHTML(item.questionNumber)}. ${escapeHTML(item.questionText)}</strong>

            <div class="survey-result-score">
                ${ratingLabels[item.rating] || item.rating + "점"}
            </div>

            <div class="record-date">
                ${escapeHTML(formatDate(item.createdAtMs))}
            </div>

            <div class="item-actions">
                <button type="button" data-edit-survey-response="${item.id}">
                    답변 수정
                </button>
            </div>
        </div>
    `).join("");

    // 답변 수정
    container.querySelectorAll("[data-edit-survey-response]").forEach((button) => {
        button.addEventListener("click", async () => {
            const item = surveyResponses.find(
                (response) => response.id === button.dataset.editSurveyResponse
            );

            if (!item) return;

            const rating = prompt(
                "수정할 답변 점수를 입력해 주세요.\n\n1. 매우 싫어요\n2. 싫어요\n3. 보통이에요\n4. 좋아요\n5. 매우 좋아요",
                item.rating
            );

            if (rating === null) return;

            const newRating = Number(rating);

            if (!Number.isInteger(newRating) || newRating < 1 || newRating > 5) {
                showMessage("1~5 사이의 숫자를 입력해 주세요.");
                return;
            }

            try {
                await updateDoc(
                    doc(db, COLLECTIONS.surveyResponses, item.id),
                    {
                        rating: newRating,
                        editedAtMs: Date.now()
                    }
                );

                showMessage("설문 답변을 수정했습니다.");

            } catch (error) {
                console.error(error);
                showMessage("답변 수정에 실패했습니다.");
            }
        });
    });
}

/* ==========================================
   체험 종료 및 데이터 초기화
========================================== */

// 설문 질문은 유지하고, 설문 응답은 삭제합니다.
async function deleteCollectionInBatches(collectionName) {
    const snapshot = await getDocs(collection(db, collectionName));

    const documents = snapshot.docs;

    for (let i = 0; i < documents.length; i += 450) {
        const batch = writeBatch(db);

        documents.slice(i, i + 450).forEach((item) => {
            batch.delete(item.ref);
        });

        await batch.commit();
    }
}

function addResetButton() {
    const settingsArea = $("experienceSettings");
    if (!settingsArea || $("finishExperienceBtn")) return;

    const button = document.createElement("button");

    button.id = "finishExperienceBtn";
    button.type = "button";
    button.textContent = "체험 종료 및 데이터 초기화";
    button.style.cssText = `
        width:100%;
        margin-top:20px;
        padding:14px;
        border:1px solid #c75c5c;
        border-radius:10px;
        background:#fff0f0;
        color:#bd5555;
        font-weight:700;
        cursor:pointer;
    `;

    settingsArea.appendChild(button);

    button.addEventListener("click", finishExperience);
}

async function finishExperience() {
    const confirmed = confirm(
        "체험을 종료하고 데이터를 초기화할까요?\n\n" +
        "삭제되는 데이터:\n" +
        "· 예산 및 지출 내역\n" +
        "· 이용인 메모\n" +
        "· 질문 응답 기록\n" +
        "· 설문 응답 결과\n\n" +
        "유지되는 데이터:\n" +
        "· 설문 질문 목록\n" +
        "· 보관 식품 목록\n\n" +
        "초기화한 데이터는 복구할 수 없습니다."
    );

    if (!confirmed) return;

    const secondConfirm = confirm("초기화를 진행할까요?");

    if (!secondConfirm) return;

    try {
        setConnectionStatus("데이터 초기화 중", false);

        await deleteCollectionInBatches(COLLECTIONS.expenses);
        await deleteCollectionInBatches(COLLECTIONS.memos);
        await deleteCollectionInBatches(COLLECTIONS.questions);
        await deleteCollectionInBatches(COLLECTIONS.questionResponses);
        await deleteCollectionInBatches(COLLECTIONS.surveyResponses);

        settings = {
            person1Name: "이용인 1",
            person2Name: "이용인 2",
            startDate: "",
            endDate: "",
            budgets: {
                person1: 0,
                person2: 0,
                company: 0
            }
        };

        await setDoc(doc(db, COLLECTIONS.settings, "current"), settings);

        editingExpenseId = null;

        // 질문하기 응답 상태 초기화
        activeQuestion = null;
        firstQuestionAnswer = null;
        secondQuestionAnswer = null;
        selectedQuestionAnswer = null;

        $("questionPlayArea")?.classList.add("hidden");

        if ($("questionResult")) {
            $("questionResult").textContent = "";
            $("questionResult").classList.add("hidden");
        }

        if ($("activeQuestionTitle")) {
            $("activeQuestionTitle").textContent = "";
        }

        if ($("activeQuestionOptions")) {
            $("activeQuestionOptions").innerHTML = "";
        }

        $("confirmQuestionBtn")?.classList.remove("hidden");
        $("shuffleQuestionBtn")?.classList.remove("hidden");

        // 자립생활 설문 응답 상태 초기화
        surveyIndex = 0;
surveyPendingRating = null;
surveySessionId = null;
selectedSurveyPerson = "person1";

document.querySelectorAll("#surveyPersonTabs .person-tab").forEach((button) => {
    button.classList.toggle(
        "active",
        button.dataset.person === selectedSurveyPerson
    );
    button.disabled = false;
});

        $("startSurveyBtn")?.classList.remove("hidden");
        $("surveyPlayArea")?.classList.add("hidden");
        $("surveySetupArea")?.classList.remove("hidden");

        if ($("activeSurveyQuestion")) {
            $("activeSurveyQuestion").textContent = "";
        }

        if ($("surveyProgress")) {
            $("surveyProgress").textContent = "1/" + surveyQuestions.length;
        }

        if ($("surveyCurrentPerson")) {
            $("surveyCurrentPerson").textContent = "";
        }

        document.querySelectorAll(".rating-button").forEach((button) => {
            button.classList.remove("selected");
        });

        $("expenseName").value = "";
        $("expenseAmount").value = "";
        $("memoContent").value = "";

        renderSettings();
        renderBudget();
        renderSurveyResults();

        $("experienceSettings")?.classList.add("hidden");

        showMessage(
            "체험 데이터 초기화가 완료되었습니다.\n설문 질문 목록은 그대로 유지됩니다."
        );

        setConnectionStatus("실시간 연결 완료");
    } catch (error) {
        console.error(error);
        setConnectionStatus("초기화 오류", false);
        showMessage("초기화 중 오류가 발생했습니다. Firebase 권한을 확인해 주세요.");
    }
}

/* ==========================================
   주택 관리 - 탭 / 물품 구매 요청
   (구매 요청은 체험 데이터 초기화 대상이 아닙니다)
========================================== */

// 식품 관리 / 물품구매요청 탭 전환
document.querySelectorAll("#housingTabs [data-housing-tab]").forEach((button) => {
    button.addEventListener("click", () => {
        const tab = button.dataset.housingTab;

        document.querySelectorAll("#housingTabs [data-housing-tab]").forEach((item) => {
            item.classList.toggle("active", item === button);
        });

        $("housingFoodArea")?.classList.toggle("hidden", tab !== "food");
        $("housingPurchaseArea")?.classList.toggle("hidden", tab !== "purchase");
    });
});

function getTodayString() {
    const date = new Date();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${date.getFullYear()}-${month}-${day}`;
}

function isValidDateString(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);

    return (
        date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day
    );
}

function formatDateOnly(value) {
    return String(value || "").replace(/-/g, ".");
}

function formatRequestDate(ms) {
    if (!ms) return "";

    return new Date(ms).toLocaleDateString("ko-KR", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    });
}

async function addPurchaseRequest() {
    const name = $("purchaseName")?.value.trim();

    if (!name) {
        showMessage("물품명을 입력해 주세요.");
        $("purchaseName")?.focus();
        return;
    }

    try {
        await addDoc(collection(db, COLLECTIONS.purchaseRequests), {
            name,
            quantity: $("purchaseQuantity")?.value.trim() || "",
            memo: $("purchaseMemo")?.value.trim() || "",
            urgent: !!$("purchaseUrgent")?.checked,
            status: "requested",
            purchasedDate: "",
            ...nowData()
        });

        $("purchaseName").value = "";
        $("purchaseQuantity").value = "";
        $("purchaseMemo").value = "";
        $("purchaseUrgent").checked = false;
        $("purchaseName").focus();
    } catch (error) {
        console.error(error);
        showMessage("구매 요청 등록에 실패했습니다.");
    }
}

$("addPurchaseBtn")?.addEventListener("click", addPurchaseRequest);

["purchaseName", "purchaseQuantity", "purchaseMemo"].forEach((id) => {
    $(id)?.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.isComposing) {
            event.preventDefault();
            addPurchaseRequest();
        }
    });
});

function purchaseItemHTML(item, isDone) {
    const quantity = item.quantity
        ? `<div class="purchase-qty">${escapeHTML(item.quantity)}</div>`
        : "";

    const urgent = item.urgent && !isDone
        ? '<span class="purchase-badge urgent">급함</span>'
        : "";

    const memo = item.memo
        ? `<div class="record-content">${escapeHTML(item.memo)}</div>`
        : "";

    const bought = isDone
        ? `<div class="purchase-bought-date">✅ 구매일자 ${escapeHTML(formatDateOnly(item.purchasedDate) || "미입력")}</div>`
        : "";

    const actions = isDone
        ? `
            <button type="button" data-purchase-action="date" data-id="${item.id}">구매일 수정</button>
            <button type="button" data-purchase-action="undo" data-id="${item.id}">되돌리기</button>
            <button type="button" class="delete-btn" data-purchase-action="delete" data-id="${item.id}">삭제</button>
        `
        : `
            <button type="button" class="done-btn" data-purchase-action="done" data-id="${item.id}">구매 완료</button>
            <button type="button" class="delete-btn" data-purchase-action="delete" data-id="${item.id}">삭제</button>
        `;

    return `
        <div class="record-item purchase-item${item.urgent && !isDone ? " urgent" : ""}${isDone ? " done" : ""}">
            <div class="record-date">요청일 ${escapeHTML(formatRequestDate(item.createdAtMs))}</div>
            <div class="record-item-top">
                <div class="record-title">${urgent}${escapeHTML(item.name)}</div>
                ${quantity}
            </div>
            ${memo}
            ${bought}
            <div class="item-actions">${actions}</div>
        </div>
    `;
}

function renderPurchaseRequests() {
    const pendingList = $("purchasePendingList");
    const doneList = $("purchaseDoneList");

    if (!pendingList || !doneList) return;

    // 구매 필요: 급한 것 먼저, 그 다음 최신순
    const pending = purchaseRequests
        .filter((item) => item.status !== "purchased")
        .sort((a, b) =>
            (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) ||
            (b.createdAtMs || 0) - (a.createdAtMs || 0)
        );

    // 구매 완료: 구매일자 최신순
    const done = purchaseRequests
        .filter((item) => item.status === "purchased")
        .sort((a, b) =>
            String(b.purchasedDate || "").localeCompare(String(a.purchasedDate || "")) ||
            (b.createdAtMs || 0) - (a.createdAtMs || 0)
        );

    if ($("purchasePendingCount")) $("purchasePendingCount").textContent = `${pending.length}개`;
    if ($("purchaseDoneCount")) $("purchaseDoneCount").textContent = `${done.length}개`;

    $("clearPurchasedBtn")?.classList.toggle("hidden", !done.length);

    pendingList.innerHTML = pending.length
        ? pending.map((item) => purchaseItemHTML(item, false)).join("")
        : '<div class="empty-state">구매 요청한 물품이 없습니다.</div>';

    doneList.innerHTML = done.length
        ? done.map((item) => purchaseItemHTML(item, true)).join("")
        : '<div class="empty-state">구매 완료된 물품이 없습니다.</div>';
}

function askPurchaseDate(defaultValue) {
    const input = prompt("구매일자를 입력해 주세요. (예: 2026-12-21)", defaultValue);

    if (input === null) return null;

    const value = input.trim().replace(/[./]/g, "-");

    if (!isValidDateString(value)) {
        showMessage("구매일자를 2026-12-21 형식으로 입력해 주세요.");
        return null;
    }

    return value;
}

async function handlePurchaseListClick(event) {
    const button = event.target.closest("button[data-purchase-action]");
    if (!button) return;

    const item = purchaseRequests.find((request) => request.id === button.dataset.id);
    if (!item) return;

    const ref = doc(db, COLLECTIONS.purchaseRequests, item.id);
    const action = button.dataset.purchaseAction;

    try {
        if (action === "done") {
            const date = askPurchaseDate(getTodayString());
            if (!date) return;

            await updateDoc(ref, { status: "purchased", purchasedDate: date });
        } else if (action === "date") {
            const date = askPurchaseDate(item.purchasedDate || getTodayString());
            if (!date) return;

            await updateDoc(ref, { purchasedDate: date });
        } else if (action === "undo") {
            await updateDoc(ref, { status: "requested", purchasedDate: "" });
        } else if (action === "delete") {
            if (!confirm(`${item.name}을(를) 삭제할까요?`)) return;

            await deleteDoc(ref);
        }
    } catch (error) {
        console.error(error);
        showMessage("처리에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    }
}

["purchasePendingList", "purchaseDoneList"].forEach((id) => {
    $(id)?.addEventListener("click", handlePurchaseListClick);
});

$("clearPurchasedBtn")?.addEventListener("click", async () => {
    const done = purchaseRequests.filter((item) => item.status === "purchased");

    if (!done.length) return;

    if (!confirm(`구매 완료된 ${done.length}개 내역을 모두 삭제할까요?`)) return;

    try {
        const batch = writeBatch(db);

        done.forEach((item) => {
            batch.delete(doc(db, COLLECTIONS.purchaseRequests, item.id));
        });

        await batch.commit();
    } catch (error) {
        console.error(error);
        showMessage("완료 내역 삭제에 실패했습니다.");
    }
});


/* ==========================================
   초기 실행
========================================== */

async function initialize() {
    initializeFoodExpirySelects();
    initializeFoodDateTypeButtons();
    // 설문은 시작 전 이용인을 먼저 선택할 수 있도록 설정 영역을 표시합니다.
    $("surveySetupArea")?.classList.remove("hidden");
    $("surveyPlayArea")?.classList.add("hidden");
    $("startSurveyBtn")?.classList.remove("hidden");
    createSurveyExitButton();

    try {
        const settingsRef = doc(db, COLLECTIONS.settings, "current");
        const snapshot = await getDoc(settingsRef);

        if (!snapshot.exists()) {
            await setDoc(settingsRef, settings);
        }

        renderSettings();
        renderBudget();
        addResetButton();
        startRealtimeListeners();

    } catch (error) {
        console.error(error);
        setConnectionStatus("Firebase 연결 실패", false);
        showMessage("Firebase 연결에 실패했습니다. Firestore 설정과 권한을 확인해 주세요.");
    }
}

initialize();
