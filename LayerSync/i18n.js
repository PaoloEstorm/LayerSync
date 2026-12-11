// LayerSync strings, shared by the widget (page) and the popup
// order per entry: en, it, fr, es, de, cs

(() => {
  const LANGS = [['en', 'English'], ['it', 'Italiano'], ['fr', 'Français'], ['es', 'Español'], ['de', 'Deutsch'], ['cs', 'Čeština']];

  const RAW = {
    // widget
    set_folder: ['set folder', 'imposta cartella', 'choisir dossier', 'elegir carpeta', 'Ordner wählen', 'nastavit složku'],
    save_now: ['save now', 'salva ora', 'enregistrer', 'guardar ahora', 'jetzt speichern', 'uložit nyní'],
    reload_data: ['reload data', 'ricarica dati', 'recharger les données', 'recargar datos', 'Daten neu laden', 'znovu načíst data'],
    settings: ['settings', 'impostazioni', 'paramètres', 'ajustes', 'Einstellungen', 'nastavení'],
    not_syncing: ['not syncing', 'sync non attiva', 'synchro inactive', 'sincronización inactiva', 'Sync inaktiv', 'synchronizace neaktivní'],
    folder_gone: ['sync folder not found, moved or deleted?', 'cartella di sync non trovata, spostata o eliminata?',
      'dossier de synchro introuvable, déplacé ou supprimé ?', 'carpeta de sincronización no encontrada, ¿movida o eliminada?',
      'Sync-Ordner nicht gefunden – verschoben oder gelöscht?', 'složka synchronizace nenalezena – přesunuta nebo smazána?'],
    folder_empty: ['the folder is empty', 'la cartella è vuota', 'le dossier est vide', 'la carpeta está vacía', 'der Ordner ist leer', 'složka je prázdná'],
    not_up_to_date: ['{file} is not up to date, is Drive still syncing?', '{file} non è aggiornato, Drive sta ancora sincronizzando?',
      '{file} n\'est pas à jour, Drive synchronise-t-il encore ?', '{file} no está actualizado, ¿Drive sigue sincronizando?',
      '{file} ist nicht aktuell – synchronisiert Drive noch?', '{file} není aktuální – synchronizuje Drive ještě?'],
    close_tabs: ['close the other layerling tabs', 'chiudi le altre schede di layerling', 'fermez les autres onglets layerling',
      'cierra las demás pestañas de layerling', 'schließe die anderen layerling-Tabs', 'zavřete ostatní karty layerling'],
    restoring: ['restoring from folder…', 'ripristino dalla cartella…', 'restauration depuis le dossier…', 'restaurando desde la carpeta…',
      'Wiederherstellung aus dem Ordner…', 'obnovování ze složky…'],
    folder_missing: ['sync folder not found', 'cartella di sync non trovata', 'dossier de synchro introuvable', 'carpeta de sincronización no encontrada',
      'Sync-Ordner nicht gefunden', 'složka synchronizace nenalezena'],
    back_to_app: ['{msg}, back to layerling…', '{msg}, torno a layerling…', '{msg}, retour à layerling…', '{msg}, volviendo a layerling…',
      '{msg}, zurück zu layerling…', '{msg}, návrat do layerling…'],
    restore_failed: ['restore failed: {err}', 'ripristino non riuscito: {err}', 'échec de la restauration : {err}', 'la restauración falló: {err}',
      'Wiederherstellung fehlgeschlagen: {err}', 'obnovení selhalo: {err}'],
    retry: ['retry', 'riprova', 'réessayer', 'reintentar', 'erneut versuchen', 'zkusit znovu'],
    no_folder_set: ['no sync folder set', 'nessuna cartella di sync impostata', 'aucun dossier de synchro défini', 'no hay carpeta de sincronización',
      'kein Sync-Ordner festgelegt', 'není nastavena složka synchronizace'],
    allow_access: ['allow access to the folder', 'consenti l\'accesso alla cartella', 'autorisez l\'accès au dossier', 'permite el acceso a la carpeta',
      'Zugriff auf den Ordner erlauben', 'povolte přístup ke složce'],
    allow: ['allow', 'consenti', 'autoriser', 'permitir', 'erlauben', 'povolit'],
    folder_updated: ['folder updated by {device}', 'cartella aggiornata da {device}', 'dossier mis à jour par {device}', 'carpeta actualizada por {device}',
      'Ordner aktualisiert von {device}', 'složka aktualizována z {device}'],
    load: ['load', 'carica', 'charger', 'cargar', 'laden', 'načíst'],
    conflict: ['conflict: folder changed by {device} ({time}) and unsaved local changes',
      'conflitto: cartella modificata da {device} ({time}) e modifiche locali non salvate',
      'conflit : dossier modifié par {device} ({time}) et modifications locales non enregistrées',
      'conflicto: carpeta modificada por {device} ({time}) y cambios locales sin guardar',
      'Konflikt: Ordner geändert von {device} ({time}) und ungespeicherte lokale Änderungen',
      'konflikt: složka změněna z {device} ({time}) a neuložené místní změny'],
    load_from_folder: ['load from folder', 'carica dalla cartella', 'charger depuis le dossier', 'cargar desde la carpeta', 'aus Ordner laden', 'načíst ze složky'],
    overwrite_folder: ['overwrite folder', 'sovrascrivi la cartella', 'écraser le dossier', 'sobrescribir la carpeta', 'Ordner überschreiben', 'přepsat složku'],
    reconnect_msg: ['reconnect the sync folder', 'riconnetti la cartella di sync', 'reconnectez le dossier de synchro', 'vuelve a conectar la carpeta de sincronización',
      'Sync-Ordner erneut verbinden', 'znovu připojte složku synchronizace'],
    reconnect: ['reconnect', 'riconnetti', 'reconnecter', 'reconectar', 'verbinden', 'připojit'],
    sync_error: ['sync error: {err}', 'errore di sync: {err}', 'erreur de synchro : {err}', 'error de sincronización: {err}', 'Sync-Fehler: {err}', 'chyba synchronizace: {err}'],
    not_active: ['sync is not active', 'la sync non è attiva', 'la synchro n\'est pas active', 'la sincronización no está activa', 'Sync ist nicht aktiv', 'synchronizace není aktivní'],
    popup_failed: ['click the LayerSync icon in the toolbar for the settings', 'clicca l\'icona di LayerSync nella barra per le impostazioni',
      'cliquez sur l\'icône LayerSync dans la barre d\'outils pour les paramètres', 'haz clic en el icono de LayerSync en la barra de herramientas para los ajustes',
      'klicke auf das LayerSync-Symbol in der Symbolleiste für die Einstellungen', 'pro nastavení klikněte na ikonu LayerSync na panelu nástrojů'],
    choose_folder: ['choose the sync folder', 'scegli la cartella di sync', 'choisissez le dossier de synchro', 'elige la carpeta de sincronización',
      'wähle den Sync-Ordner', 'vyberte složku synchronizace'],

    // popup
    folder: ['Folder', 'Cartella', 'Dossier', 'Carpeta', 'Ordner', 'Složka'],
    last_save: ['Last save', 'Ultimo salvataggio', 'Dernier enregistrement', 'Último guardado', 'Zuletzt gespeichert', 'Poslední uložení'],
    p_save_now: ['Save now', 'Salva ora', 'Enregistrer maintenant', 'Guardar ahora', 'Jetzt speichern', 'Uložit nyní'],
    p_reload: ['Reload data', 'Ricarica dati', 'Recharger les données', 'Recargar datos', 'Daten neu laden', 'Znovu načíst data'],
    change_folder: ['Change folder', 'Cambia cartella', 'Changer de dossier', 'Cambiar carpeta', 'Ordner ändern', 'Změnit složku'],
    p_set_folder: ['Set folder', 'Imposta cartella', 'Choisir un dossier', 'Elegir carpeta', 'Ordner wählen', 'Nastavit složku'],
    save_interval: ['Save interval', 'Intervallo di salvataggio', 'Intervalle de sauvegarde', 'Intervalo de guardado', 'Speicherintervall', 'Interval ukládání'],
    smart_save: ['Smart save', 'Salvataggio intelligente', 'Sauvegarde intelligente', 'Guardado inteligente', 'Intelligentes Speichern', 'Chytré ukládání'],
    smart_hint: ['Writes only what changed, and only if something changed. Off: every save rewrites all files.',
      'Scrive solo ciò che è cambiato, e solo se qualcosa è cambiato. Disattivato: ogni salvataggio riscrive tutti i file.',
      'N\'écrit que ce qui a changé, et seulement si quelque chose a changé. Désactivé : chaque enregistrement réécrit tous les fichiers.',
      'Escribe solo lo que cambió, y solo si algo cambió. Desactivado: cada guardado reescribe todos los archivos.',
      'Schreibt nur Geändertes, und nur wenn sich etwas geändert hat. Aus: Jedes Speichern schreibt alle Dateien neu.',
      'Zapisuje jen to, co se změnilo, a jen když se něco změnilo. Vypnuto: každé uložení přepíše všechny soubory.'],
    widget_colour: ['Widget colour', 'Colore del widget', 'Couleur du widget', 'Color del widget', 'Widget-Farbe', 'Barva widgetu'],
    reset: ['reset', 'ripristina', 'réinitialiser', 'restablecer', 'zurücksetzen', 'obnovit'],
    language: ['Language', 'Lingua', 'Langue', 'Idioma', 'Sprache', 'Jazyk'],
    not_set: ['not set', 'non impostata', 'non défini', 'sin definir', 'nicht festgelegt', 'nenastaveno'],
    not_found: ['not found', 'non trovata', 'introuvable', 'no encontrada', 'nicht gefunden', 'nenalezena'],
    open_layerling: ['open (or reload) layerling to use the folder actions', 'apri (o ricarica) layerling per usare le azioni sulla cartella',
      'ouvrez (ou rechargez) layerling pour utiliser les actions du dossier', 'abre (o recarga) layerling para usar las acciones de carpeta',
      'öffne layerling (oder lade es neu), um die Ordneraktionen zu nutzen', 'otevřete (nebo znovu načtěte) layerling pro akce se složkou'],
    saving: ['saving…', 'salvataggio…', 'enregistrement…', 'guardando…', 'speichern…', 'ukládání…'],
    saved: ['saved', 'salvato', 'enregistré', 'guardado', 'gespeichert', 'uloženo'],
    error: ['error: {err}', 'errore: {err}', 'erreur : {err}', 'error: {err}', 'Fehler: {err}', 'chyba: {err}'],
    reloading: ['reloading data from the folder…', 'ricarico i dati dalla cartella…', 'rechargement des données depuis le dossier…',
      'recargando datos desde la carpeta…', 'Daten werden aus dem Ordner neu geladen…', 'opětovné načítání dat ze složky…'],
    click_label: ['click "{label}" at the top of the layerling page', 'clicca "{label}" in alto nella pagina di layerling',
      'cliquez sur « {label} » en haut de la page layerling', 'haz clic en «{label}» en la parte superior de la página de layerling',
      'klicke oben auf der layerling-Seite auf „{label}“', 'klikněte na „{label}“ v horní části stránky layerling'],
    new_version: ['New version', 'Nuova versione', 'Nouvelle version', 'Nueva versión', 'Neue Version', 'Nová verze'],
    download: ['Download', 'Scarica', 'Télécharger', 'Descargar', 'Herunterladen', 'Stáhnout'],
  };

  const IDX = Object.fromEntries(LANGS.map(([c], i) => [c, i]));

  function t(lang, key, vars) {
    const row = RAW[key];
    const s = row ? (row[IDX[lang]] || row[0]) : key;  // missing language falls back to english
    return s.replace(/\{(\w+)\}/g, (m, n) => (vars && n in vars ? vars[n] : m));
  }

  globalThis.__lsyncI18n = { t, LANGS };
})();
