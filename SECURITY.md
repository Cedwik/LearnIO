# Sécurité

## Usage

- Le site actuel s'exécute entièrement dans le navigateur : il n'envoie aucune donnée et ne pilote aucun automate réel.
- Le programme saisi n'est jamais exécuté comme du code du navigateur : il est analysé et vérifié par le cœur Rust.
- Quand les pilotes vers de vrais automates arriveront (application de bureau) : **jamais sur une installation en production**, S7comm et Modbus TCP sur réseau isolé uniquement, OPC UA signé et chiffré par défaut.

## Règles du dépôt

- Aucun mot de passe, certificat, clé ni identifiant dans le code ou dans les fichiers de scène.
- Aucune adresse IP d'automate réel, aucun projet TIA Portal d'un client ou d'un employeur.
- Toutes les données reçues du réseau ou d'un fichier sont validées avant usage.
- Bibliothèques externes connues, maintenues, versions fixées ; `cargo audit` avant chaque livraison.

## Signaler une faille

Merci de ne pas ouvrir de ticket public. Utilisez l'onglet **Security › Report a vulnerability** du dépôt GitHub.
