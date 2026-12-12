// ==UserScript==
// @name         SQNS · Помощник медзаписи
// @namespace    sqns-medzapis
// @version      1.29.4.2
// @description  Шаблоны дневника приёма и протокола ЕГИСЗ (СЭМД 227) для SQNS с предзаполнением по услугам и зубам визита
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @noframes
// @run-at       document-idle
// @grant        none
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/templates.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/teeth-draw.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/services.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/ortho.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/svc-engine.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/formula.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/plan.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/prep.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/plan-exec.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/general-settings.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/doctors.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/print.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/patients.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/photos.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/sched.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/ticket.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/reception.js?v=1.29.4.2
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/engine.js?v=1.29.4.2
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/sqns-medzapis.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage3-pilot/sqns-medzapis.user.js
// @homepageURL  https://github.com/SolnOmega/sqns-medzapis
// ==/UserScript==

// Весь код — в templates.js (шаблоны дневника), teeth-draw.js (общая схема зубов), services.js (сценарии услуг), ortho.js (ортопедия), svc-engine.js (вкладка «Услуги»), formula.js (вкладка «Первичный приём»), plan.js (вкладка «План»), prep.js (вкладка «Подготовка»), plan-exec.js (услуги из плана лечения), doctors.js (смена врача), print.js (печать), patients.js (пациенты: поиск и открытие карточки), photos.js (фото пациентов), sched.js (запись к врачу — Google Календарь) и engine.js (панель и боковые кнопки).
// При каждом обновлении поднимайте @version и ?v= во всех строках @require.
