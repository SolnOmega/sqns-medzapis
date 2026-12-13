// ==UserScript==
// @name         SQNS · Помощник медзаписи
// @namespace    sqns-medzapis
// @version      1.29.4.14
// @description  Шаблоны дневника приёма и протокола ЕГИСЗ (СЭМД 227) для SQNS с предзаполнением по услугам и зубам визита
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @noframes
// @run-at       document-idle
// @grant        none
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/templates.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/teeth-draw.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/services.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/ortho.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/svc-engine.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/formula.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/plan.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/prep.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/plan-exec.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/general-settings.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/doctors.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/print.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/patients.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/photos.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/sched.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/ticket.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/reception.js?v=1.29.4.14
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/c2f8d655e5ade87208723e397394dd46a9fe78e9/engine.js?v=1.29.4.14
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-medzapis.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-medzapis.user.js
// @homepageURL  https://github.com/SolnOmega/sqns-medzapis
// ==/UserScript==

// Весь код — в templates.js (шаблоны дневника), teeth-draw.js (общая схема зубов), services.js (сценарии услуг), ortho.js (ортопедия), svc-engine.js (вкладка «Услуги»), formula.js (вкладка «Первичный приём»), plan.js (вкладка «План»), prep.js (вкладка «Подготовка»), plan-exec.js (услуги из плана лечения), doctors.js (смена врача), print.js (печать), patients.js (пациенты: поиск и открытие карточки), photos.js (фото пациентов), sched.js (запись к врачу — Google Календарь) и engine.js (панель и боковые кнопки).
// При каждом обновлении поднимайте @version и ?v= во всех строках @require.
