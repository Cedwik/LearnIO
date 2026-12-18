# Sécurité

## Usage

- LearnIO est un outil d'apprentissage et de test. **Ne le connectez jamais à une installation en production.**
- S7comm et Modbus TCP n'offrent ni authentification ni chiffrement : réseau isolé ou banc d'essai uniquement.
- OPC UA est utilisé en mode signé et chiffré par défaut.

## Règles du dépôt

- Aucun mot de passe, certificat, clé ni identifiant dans le code ou dans les fichiers de scène.
- Aucune adresse IP d'automate réel, aucun projet TIA Portal d'un client ou d'un employeur.
- Toutes les données reçues du réseau ou d'un fichier sont validées avant usage.
- Bibliothèques externes connues, maintenues, versions fixées ; `cargo audit` avant chaque livraison.

## Signaler une faille

Merci de ne pas ouvrir de ticket public. Utilisez l'onglet **Security › Report a vulnerability** du dépôt GitHub.
