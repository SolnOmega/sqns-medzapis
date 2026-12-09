// ==UserScript==
// @name         SQNS · Помощник медзаписи
// @namespace    sqns-medzapis
// @version      1.29.0
// @description  Шаблоны дневника приёма и протокола ЕГИСЗ (СЭМД 227) для SQNS с предзаполнением по услугам и зубам визита
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @noframes
// @run-at       document-idle
// @grant        none
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/templates.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/teeth-draw.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/services.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/ortho.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/svc-engine.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/formula.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/plan.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/prep.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/plan-exec.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/doctors.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/print.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/patients.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/photos.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/google-calendar-oauth-pilot/sched.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/ticket.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/reception.js?v=1.29.0
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/google-calendar-oauth-pilot/engine.js?v=1.29.0
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/google-calendar-oauth-pilot/sqns-medzapis.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/google-calendar-oauth-pilot/sqns-medzapis.user.js
// @homepageURL  https://github.com/SolnOmega/sqns-medzapis
// ==/UserScript==

// Весь код — в templates.js (шаблоны дневника), teeth-draw.js (общая схема зубов), services.js (сценарии услуг), ortho.js (ортопедия), svc-engine.js (вкладка «Услуги»), formula.js (вкладка «Первичный приём»), plan.js (вкладка «План»), prep.js (вкладка «Подготовка»), plan-exec.js (услуги из плана лечения), doctors.js (смена врача), print.js (печать), patients.js (пациенты: поиск и открытие карточки), photos.js (фото пациентов), sched.js (запись к врачу — Google Календарь) и engine.js (панель и боковые кнопки).
// При каждом обновлении поднимайте @version и ?v= во всех строках @require.
