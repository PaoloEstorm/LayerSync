// LayerSync strings, shared by the widget (page) and the popup
// order per entry: en, it, fr, es, de, cs

(() => {
  const LANGS = [['en', 'English'], ['it', 'Italiano'], ['fr', 'Français'], ['es', 'Español'], ['de', 'Deutsch'], ['cs', 'Čeština']];

  const RAW = {
    // widget
    set_folder: ['Set folder', 'Imposta cartella', 'Choisir dossier', 'Elegir carpeta', 'Ordner wählen', 'Nastavit složku'],
    save_now: ['Save now', 'Salva ora', 'Enregistrer', 'Guardar ahora', 'Jetzt speichern', 'Uložit nyní'],
    reload_data: ['Reload data', 'Ricarica dati', 'Recharger les données', 'Recargar datos', 'Daten neu laden', 'Znovu načíst data'],
    settings: ['Settings', 'Impostazioni', 'Paramètres', 'Ajustes', 'Einstellungen', 'Nastavení'],
    not_syncing: ['Not syncing', 'Sync non attiva', 'Synchro inactive', 'Sincronización inactiva', 'Sync inaktiv', 'Synchronizace neaktivní'],
    folder_gone: ['Sync folder not found, moved or deleted?', 'Cartella di sync non trovata, spostata o eliminata?',
      'Dossier de synchro introuvable, déplacé ou supprimé ?', 'Carpeta de sincronización no encontrada, ¿movida o eliminada?',
      'Sync-Ordner nicht gefunden – verschoben oder gelöscht?', 'Složka synchronizace nenalezena – přesunuta nebo smazána?'],
    folder_empty: ['The folder is empty', 'La cartella è vuota', 'Le dossier est vide', 'La carpeta está vacía', 'Der Ordner ist leer', 'Složka je prázdná'],
    not_up_to_date: ['{file} is not up to date, is the cloud still syncing?', '{file} non è aggiornato, il cloud sta ancora sincronizzando?',
      '{file} n\'est pas à jour, le cloud synchronise-t-il encore ?', '{file} no está actualizado, ¿la nube sigue sincronizando?',
      '{file} ist nicht aktuell – synchronisiert die Cloud noch?', '{file} není aktuální – synchronizuje cloud ještě?'],
    close_tabs: ['Close the other layerling tabs', 'Chiudi le altre schede di layerling', 'Fermez les autres onglets layerling',
      'Cierra las demás pestañas de layerling', 'Schließe die anderen layerling-Tabs', 'Zavřete ostatní karty layerling'],
    restoring: ['Restoring from folder…', 'Ripristino dalla cartella…', 'Restauration depuis le dossier…', 'Restaurando desde la carpeta…',
      'Wiederherstellung aus dem Ordner…', 'Obnovování ze složky…'],
    folder_missing: ['Sync folder not found', 'Cartella di sync non trovata', 'Dossier de synchro introuvable', 'Carpeta de sincronización no encontrada',
      'Sync-Ordner nicht gefunden', 'Složka synchronizace nenalezena'],
    back_to_app: ['{msg}, back to layerling…', '{msg}, torno a layerling…', '{msg}, retour à layerling…', '{msg}, volviendo a layerling…',
      '{msg}, zurück zu layerling…', '{msg}, návrat do layerling…'],
    restore_failed: ['Restore failed: {err}', 'Ripristino non riuscito: {err}', 'Échec de la restauration : {err}', 'La restauración falló: {err}',
      'Wiederherstellung fehlgeschlagen: {err}', 'Obnovení selhalo: {err}'],
    retry: ['Retry', 'Riprova', 'Réessayer', 'Reintentar', 'Erneut versuchen', 'Zkusit znovu'],
    no_folder_set: ['No sync folder set', 'Nessuna cartella di sync impostata', 'Aucun dossier de synchro défini', 'No hay carpeta de sincronización',
      'Kein Sync-Ordner festgelegt', 'Není nastavena složka synchronizace'],
    allow_access: ['Allow access to the folder', 'Consenti l\'accesso alla cartella', 'Autorisez l\'accès au dossier', 'Permite el acceso a la carpeta',
      'Zugriff auf den Ordner erlauben', 'Povolte přístup ke složce'],
    allow: ['Allow', 'Consenti', 'Autoriser', 'Permitir', 'Erlauben', 'Povolit'],
    folder_updated: ['Folder updated by {device}', 'Cartella aggiornata da {device}', 'Dossier mis à jour par {device}', 'Carpeta actualizada por {device}',
      'Ordner aktualisiert von {device}', 'Složka aktualizována z {device}'],
    load: ['Load', 'Carica', 'Charger', 'Cargar', 'Laden', 'Načíst'],
    sync_incomplete: ['Sync not completed: {n} files from {device} haven\'t arrived yet.', 'Sync non completata: {n} file da {device} non sono ancora arrivati.',
      'Synchro incomplète : {n} fichiers de {device} ne sont pas encore arrivés.', 'Sincronización incompleta: {n} archivos de {device} aún no han llegado.',
      'Synchronisierung unvollständig: {n} Dateien von {device} sind noch nicht angekommen.', 'Synchronizace nedokončena: {n} souborů z {device} ještě nedorazilo.'],
    sync_incomplete_1: ['Sync not completed: 1 file from {device} hasn\'t arrived yet.', 'Sync non completata: 1 file da {device} non è ancora arrivato.',
      'Synchro incomplète : 1 fichier de {device} n\'est pas encore arrivé.', 'Sincronización incompleta: 1 archivo de {device} aún no ha llegado.',
      'Synchronisierung unvollständig: 1 Datei von {device} ist noch nicht angekommen.', 'Synchronizace nedokončena: 1 soubor z {device} ještě nedorazil.'],
    conflict_history: ['The sync folder has a different history than this computer (folder rev {folder}, here {local}, written by {device}): loading from the folder is usually right',
      'La cartella di sync ha una storia diversa da questo computer (cartella rev {folder}, qui {local}, scritta da {device}): di solito conviene caricare dalla cartella',
      'Le dossier de synchro a un historique différent de cet ordinateur (dossier rév. {folder}, ici {local}, écrit par {device}) : il vaut généralement mieux charger depuis le dossier',
      'La carpeta de sincronización tiene un historial distinto al de este ordenador (carpeta rev {folder}, aquí {local}, escrita por {device}): normalmente conviene cargar desde la carpeta',
      'Der Sync-Ordner hat einen anderen Verlauf als dieser Computer (Ordner Rev. {folder}, hier {local}, geschrieben von {device}): meist ist Laden aus dem Ordner richtig',
      'Složka synchronizace má jinou historii než tento počítač (složka rev {folder}, zde {local}, zapsal {device}): obvykle je správné načíst ze složky'],
    conflict: ['Conflict: folder changed by {device} ({time}) and unsaved local changes',
      'Conflitto: cartella modificata da {device} ({time}) e modifiche locali non salvate',
      'Conflit : dossier modifié par {device} ({time}) et modifications locales non enregistrées',
      'Conflicto: carpeta modificada por {device} ({time}) y cambios locales sin guardar',
      'Konflikt: Ordner geändert von {device} ({time}) und ungespeicherte lokale Änderungen',
      'Konflikt: složka změněna z {device} ({time}) a neuložené místní změny'],
    load_from_folder: ['Load from folder', 'Carica dalla cartella', 'Charger depuis le dossier', 'Cargar desde la carpeta', 'Aus Ordner laden', 'Načíst ze složky'],
    overwrite_folder: ['Overwrite folder', 'Sovrascrivi la cartella', 'Écraser le dossier', 'Sobrescribir la carpeta', 'Ordner überschreiben', 'Přepsat složku'],
    reconnect_msg: ['Reconnect the sync folder', 'Riconnetti la cartella di sync', 'Reconnectez le dossier de synchro', 'Vuelve a conectar la carpeta de sincronización',
      'Sync-Ordner erneut verbinden', 'Znovu připojte složku synchronizace'],
    reconnect: ['Reconnect', 'Riconnetti', 'Reconnecter', 'Reconectar', 'Verbinden', 'Připojit'],
    sync_error: ['Sync error: {err}', 'Errore di sync: {err}', 'Erreur de synchro : {err}', 'Error de sincronización: {err}', 'Sync-Fehler: {err}', 'Chyba synchronizace: {err}'],
    not_active: ['Sync is not active', 'La sync non è attiva', 'La synchro n\'est pas active', 'La sincronización no está activa', 'Sync ist nicht aktiv', 'Synchronizace není aktivní'],
    popup_failed: ['Click the LayerSync icon in the toolbar for the settings', 'Clicca l\'icona di LayerSync nella barra per le impostazioni',
      'Cliquez sur l\'icône LayerSync dans la barre d\'outils pour les paramètres', 'Haz clic en el icono de LayerSync en la barra de herramientas para los ajustes',
      'Klicke auf das LayerSync-Symbol in der Symbolleiste für die Einstellungen', 'Pro nastavení klikněte na ikonu LayerSync na panelu nástrojů'],
    choose_folder: ['Choose the sync folder', 'Scegli la cartella di sync', 'Choisissez le dossier de synchro', 'Elige la carpeta de sincronización',
      'Wähle den Sync-Ordner', 'Vyberte složku synchronizace'],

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
    reset: ['Reset', 'Ripristina', 'Réinitialiser', 'Restablecer', 'Zurücksetzen', 'Obnovit'],
    language: ['Language', 'Lingua', 'Langue', 'Idioma', 'Sprache', 'Jazyk'],
    debug_log: ['Debug log', 'Log di debug', 'Journal de débogage', 'Registro de depuración', 'Debug-Protokoll', 'Ladicí protokol'],
    clear_log: ['Clear log', 'Pulisci log', 'Vider le journal', 'Vaciar registro', 'Protokoll leeren', 'Vymazat protokol'],
    log_cleared: ['Log cleared', 'Log pulito', 'Journal vidé', 'Registro vaciado', 'Protokoll geleert', 'Protokol vymazán'],
    migrated: ['Sync folder converted to the new format, old files moved to old_data', 'Cartella di sync convertita al nuovo formato, vecchi file spostati in old_data',
      'Dossier de synchro converti au nouveau format, anciens fichiers déplacés dans old_data', 'Carpeta de sincronización convertida al nuevo formato, archivos antiguos movidos a old_data',
      'Sync-Ordner ins neue Format umgewandelt, alte Dateien nach old_data verschoben', 'Složka synchronizace převedena na nový formát, staré soubory přesunuty do old_data'],
    not_set: ['Not set', 'Non impostata', 'Non défini', 'Sin definir', 'Nicht festgelegt', 'Nenastaveno'],
    not_found: ['Not found', 'Non trovata', 'Introuvable', 'No encontrada', 'Nicht gefunden', 'Nenalezena'],
    open_layerling: ['Open (or reload) layerling to use the folder actions', 'Apri (o ricarica) layerling per usare le azioni sulla cartella',
      'Ouvrez (ou rechargez) layerling pour utiliser les actions du dossier', 'Abre (o recarga) layerling para usar las acciones de carpeta',
      'Öffne layerling (oder lade es neu), um die Ordneraktionen zu nutzen', 'Otevřete (nebo znovu načtěte) layerling pro akce se složkou'],
    saving: ['Saving…', 'Salvataggio…', 'Enregistrement…', 'Guardando…', 'Speichern…', 'Ukládání…'],
    saved: ['Saved', 'Salvato', 'Enregistré', 'Guardado', 'Gespeichert', 'Uloženo'],
    error: ['Error: {err}', 'Errore: {err}', 'Erreur : {err}', 'Error: {err}', 'Fehler: {err}', 'Chyba: {err}'],
    reloading: ['Reloading data from the folder…', 'Ricarico i dati dalla cartella…', 'Rechargement des données depuis le dossier…',
      'Recargando datos desde la carpeta…', 'Daten werden aus dem Ordner neu geladen…', 'Opětovné načítání dat ze složky…'],
    click_label: ['Click "{label}" at the top of the layerling page', 'Clicca "{label}" in alto nella pagina di layerling',
      'Cliquez sur « {label} » en haut de la page layerling', 'Haz clic en «{label}» en la parte superior de la página de layerling',
      'Klicke oben auf der layerling-Seite auf „{label}“', 'Klikněte na „{label}“ v horní části stránky layerling'],
    new_version: ['New version', 'Nuova versione', 'Nouvelle version', 'Nueva versión', 'Neue Version', 'Nová verze'],
    download: ['Download', 'Scarica', 'Télécharger', 'Descargar', 'Herunterladen', 'Stáhnout'],
  };

  const IDX = Object.fromEntries(LANGS.map(([c], i) => [c, i]));

  function t(lang, key, vars) {
    const row = RAW[key];
    const s = row ? (row[IDX[lang]] || row[0]) : key;  // missing language falls back to english
    return s.replace(/\{(\w+)\}/g, (m, n) => {
      if (!vars || !(n in vars)) return m;
      const v = String(vars[n]);
      return (n === 'err' || n === 'msg') && m !== s && s.indexOf(m) > 0 && lang !== 'de' && /^\p{Lu}\p{Ll}/u.test(v) ? v[0].toLowerCase() + v.slice(1) : v;   // mid sentence: lower case
    });
  }

  globalThis.__lsyncI18n = { t, LANGS };
})();
