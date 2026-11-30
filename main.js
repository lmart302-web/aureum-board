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
     foodItems: "houseBoardFoodItems"
};

const $ = (id) => document.getElementById(id);

let settings = {
    person1Name: "이용인 1",
    person2Name: "이용인 2",
    startDate: "",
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


/* ==========================================
   화면 이동
========================================== */

function changeView(viewName) {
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
    settings.startDate = $("experienceStart")?.value || "";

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

// 등록 후 오늘 날짜로 초기화
function resetFoodExpirySelects() {
    const today = new Date();

    $("foodExpiryYear").value = String(today.getFullYear());
    $("foodExpiryMonth").value = String(today.getMonth() + 1);

    updateFoodExpiryDays();

    $("foodExpiryDay").value = String(today.getDate());

    updateFoodExpiryValue();
}
// 식품 등록
$("addFoodBtn")?.addEventListener("click", async () => {
    const name = $("foodName")?.value.trim();
    const quantity = Number($("foodQuantity")?.value);
    const expirationDate = $("foodExpiry")?.value;
    const storage = $("foodStorage")?.value;

    if (!name) {
        showMessage("상품명을 입력해 주세요.");
        return;
    }

    if (!Number.isInteger(quantity) || quantity < 1) {
        showMessage("수량은 1개 이상 입력해 주세요.");
        return;
    }

    if (!expirationDate) {
        showMessage("유통기한을 선택해 주세요.");
        return;
    }

    try {
        await addDoc(collection(db, COLLECTIONS.foodItems), {
            name,
            quantity,
            expirationDate,
            storage,
            ...nowData()
        });

        $("foodName").value = "";
$("foodQuantity").value = "";
resetFoodExpirySelects();
$("foodStorage").value = "fridge";

  

    } catch (error) {
        console.error(error);
        showMessage("식품 등록에 실패했습니다.");
    }
});


// 유통기한 날짜 표시
function formatFoodDate(value) {
    if (!value) return "";

    const parts = value.split("-");
    return `${parts[0]}.${parts[1]}.${parts[2]}`;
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
            text: "유통기한 경과",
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


// 식품 목록 표시
function renderFoodItems() {
    const fridgeList = $("fridgeFoodList");
    const roomList = $("roomFoodList");

    if (!fridgeList || !roomList) return;

    // 유통기한이 빠른 순서대로 정렬
    const sortedItems = [...foodItems].sort((a, b) => {
        return (a.expirationDate || "9999-99-99")
            .localeCompare(b.expirationDate || "9999-99-99");
    });

    const fridgeItems = sortedItems.filter(
        (item) => item.storage === "fridge"
    );

    const roomItems = sortedItems.filter(
        (item) => item.storage === "room"
    );

    // 보관 장소별 개수 표시
    if ($("fridgeFoodCount")) {
        $("fridgeFoodCount").textContent = `${fridgeItems.length}개`;
    }

    if ($("roomFoodCount")) {
        $("roomFoodCount").textContent = `${roomItems.length}개`;
    }

    // 목록 생성
    function makeFoodList(items) {
        if (!items.length) {
            return '<div class="empty-state">등록된 식품이 없습니다.</div>';
        }

        return items.map((item) => {
            const expiryInfo = getFoodExpiryInfo(item.expirationDate);

            return `
                <div class="record-item food-item">
                    <div class="expense-item-top">
                        <div>
                            <div class="record-title">
                                ${escapeHTML(item.name)}
                            </div>

                            <div class="record-date">
                                수량: ${escapeHTML(item.quantity)}개
                            </div>

                            <div class="record-date">
                                유통기한: ${escapeHTML(formatFoodDate(item.expirationDate))}
                            </div>

                            ${expiryInfo ? `
                                <span class="food-expiry-badge ${expiryInfo.className}">
    ${expiryInfo.className === "food-expired" ? "🔴 " :
      expiryInfo.className === "food-soon" ? "🟠 " : "🟢 "}
    ${escapeHTML(expiryInfo.text)}
</span>
                            ` : ""}
                        </div>
                    </div>

                    <div class="item-actions">
                        <button type="button" data-edit-food="${item.id}">
                            수량 수정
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

    fridgeList.innerHTML = makeFoodList(fridgeItems);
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
   초기 실행
========================================== */

async function initialize() {
    initializeFoodExpirySelects();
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
