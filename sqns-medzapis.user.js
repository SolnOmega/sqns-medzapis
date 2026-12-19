// ==UserScript==
// @name         SQNS · Помощник медзаписи
// @namespace    sqns-medzapis
// @version      1.29.4.25
// @description  Шаблоны дневника приёма и протокола ЕГИСЗ (СЭМД 227) для SQNS с предзаполнением по услугам и зубам визита
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @noframes
// @run-at       document-idle
// @grant        none
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/templates.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/teeth-draw.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/services.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/ortho.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/b3011b80f849a02d5541d499d255e6b742c11c6c/svc-engine.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/17b42c6c20a7fb92922b660941b40c8d3950b955/formula.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/002481546b22b3ad83729372460271d970fe85a9/plan.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/002481546b22b3ad83729372460271d970fe85a9/prep.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/plan-exec.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/general-settings.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/b3011b80f849a02d5541d499d255e6b742c11c6c/user-preferences.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/21e8eaed2737ace02c792610c918172ba152efbb/doctors.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/print.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/patients.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/f03163e618d2005d811f938c842e8d690bf772ef/photos.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/21e8eaed2737ace02c792610c918172ba152efbb/sched.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/ticket.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/130b2b69c3cd5eeee04eccd5b4322e54a2e93a08/reception.js?v=1.29.4.25
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/21e8eaed2737ace02c792610c918172ba152efbb/engine.js?v=1.29.4.25
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-medzapis.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-medzapis.user.js
// @homepageURL  https://github.com/SolnOmega/sqns-medzapis
// ==/UserScript==

// Весь код — в templates.js (шаблоны дневника), teeth-draw.js (общая схема зубов), services.js (сценарии услуг), ortho.js (ортопедия), svc-engine.js (вкладка «Услуги»), formula.js (вкладка «Первичный приём»), plan.js (вкладка «План»), prep.js (вкладка «Подготовка»), plan-exec.js (услуги из плана лечения), user-preferences.js (личные настройки), doctors.js (смена врача), print.js (печать), patients.js (пациенты: поиск и открытие карточки), photos.js (фото пациентов), sched.js (запись к врачу — Google Календарь) и engine.js (панель и боковые кнопки).
// При каждом обновлении поднимайте @version и ?v= во всех строках @require.
